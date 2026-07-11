package knowledgebases

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5/pgxpool"
)

// encodeTestVector mirrors kbingest.EncodeVector (not imported to avoid a
// package cycle: kbingest already imports knowledgebases in its tests).
func encodeTestVector(vector []float32) string {
	const dims = 1536
	var builder strings.Builder
	builder.WriteByte('[')
	for i := 0; i < dims; i++ {
		if i > 0 {
			builder.WriteByte(',')
		}
		if i < len(vector) {
			builder.WriteString(strconv.FormatFloat(float64(vector[i]), 'g', -1, 32))
		} else {
			builder.WriteByte('0')
		}
	}
	builder.WriteByte(']')
	return builder.String()
}

// insertChunk writes a chunk with a controlled embedding so leg ordering is
// fully deterministic.
func insertChunk(t *testing.T, pool *pgxpool.Pool, workspaceID, kbID, docID string, index int, content string, vector []float32) {
	t.Helper()
	_, err := pool.Exec(context.Background(), `
		INSERT INTO kb_chunks (id, workspace_id, kb_id, document_id, chunk_index, content,
			token_count, embedding, embedding_model)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8::halfvec,'openai/text-embedding-3-small')
	`, "chunk-"+docID+"-"+strconv.Itoa(index), workspaceID, kbID, docID, index, content,
		len(strings.Fields(content)), encodeTestVector(vector))
	if err != nil {
		t.Fatalf("insert chunk: %v", err)
	}
}

func newSearchFixture(t *testing.T, pool *pgxpool.Pool, workspaceID string) (Repository, KnowledgeBase, Document) {
	t.Helper()
	repo := NewRepository(pool)
	kb, err := repo.Create(context.Background(), workspaceID, UpsertKnowledgeBaseRequest{Name: "Search KB " + workspaceID})
	if err != nil {
		t.Fatalf("create kb: %v", err)
	}
	doc, err := repo.CreateDocument(context.Background(), workspaceID, kb.ID, CreateDocumentRequest{
		Title: "Search Doc", Content: "seed content " + workspaceID,
	})
	if err != nil {
		t.Fatalf("create doc: %v", err)
	}
	return repo, kb, doc
}

func TestSearch(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	repo, kb, doc := newSearchFixture(t, pool, workspaceID)
	ctx := context.Background()

	// Controlled geometry: the query vector is [1,0,0].
	queryVector := encodeTestVector([]float32{1, 0, 0})
	// c0: close to the query AND contains the keyword -> should win hybrid.
	insertChunk(t, pool, workspaceID, kb.ID, doc.ID, 0, "refund policy for premium plans", []float32{1, 0.1, 0})
	// c1: closest semantically, no keyword hit.
	insertChunk(t, pool, workspaceID, kb.ID, doc.ID, 1, "billing cycles and invoices", []float32{1, 0, 0})
	// c2: keyword hit only, semantically far.
	insertChunk(t, pool, workspaceID, kb.ID, doc.ID, 2, "unrelated refund text", []float32{0, 1, 0})

	// Another tenant with identical content must never leak into results.
	otherWorkspace := testdb.NewWorkspace(t, pool)
	_, otherKB, otherDoc := newSearchFixture(t, pool, otherWorkspace)
	insertChunk(t, pool, otherWorkspace, otherKB.ID, otherDoc.ID, 0, "refund policy for premium plans", []float32{1, 0, 0})

	t.Run("semantic ordering by cosine distance", func(t *testing.T) {
		results, err := repo.Search(ctx, kb, SearchRequest{Query: "irrelevant", TopK: 8, Mode: "semantic", EfSearch: 40}, queryVector)
		if err != nil {
			t.Fatalf("Search: %v", err)
		}
		if len(results) != 3 {
			t.Fatalf("results = %d, want 3", len(results))
		}
		if results[0].ChunkIndex != 1 {
			t.Fatalf("top semantic = chunk %d, want 1 (exact direction match)", results[0].ChunkIndex)
		}
		if results[0].SemanticRank == nil || *results[0].SemanticRank != 1 || results[0].KeywordRank != nil {
			t.Fatalf("rank fields = %v/%v, want semantic 1, keyword nil", results[0].SemanticRank, results[0].KeywordRank)
		}
	})

	t.Run("keyword leg matches and ranks", func(t *testing.T) {
		results, err := repo.Search(ctx, kb, SearchRequest{Query: "refund", TopK: 8, Mode: "keyword", EfSearch: 40}, "")
		if err != nil {
			t.Fatalf("Search: %v", err)
		}
		if len(results) != 2 {
			t.Fatalf("results = %d, want 2 keyword hits", len(results))
		}
		for _, result := range results {
			if !strings.Contains(result.Content, "refund") {
				t.Fatalf("keyword result %q does not contain the term", result.Content)
			}
			if result.KeywordRank == nil || result.SemanticRank != nil {
				t.Fatalf("rank fields = %v/%v, want keyword set, semantic nil", result.SemanticRank, result.KeywordRank)
			}
		}
	})

	t.Run("hybrid RRF puts the both-legs chunk first", func(t *testing.T) {
		results, err := repo.Search(ctx, kb, SearchRequest{Query: "refund", TopK: 8, Mode: "hybrid", EfSearch: 40}, queryVector)
		if err != nil {
			t.Fatalf("Search: %v", err)
		}
		if len(results) != 3 {
			t.Fatalf("results = %d, want 3", len(results))
		}
		top := results[0]
		if top.ChunkIndex != 0 {
			t.Fatalf("hybrid top = chunk %d, want 0 (present in both legs)", top.ChunkIndex)
		}
		if top.SemanticRank == nil || top.KeywordRank == nil {
			t.Fatal("hybrid top must carry both per-leg ranks")
		}
		if top.DocumentName != "Search Doc" {
			t.Fatalf("documentName = %q", top.DocumentName)
		}
		for i := 1; i < len(results); i++ {
			if results[i].Score > results[i-1].Score {
				t.Fatalf("results not sorted by fused score: %v", results)
			}
		}
	})

	t.Run("tenant filtering", func(t *testing.T) {
		results, err := repo.Search(ctx, kb, SearchRequest{Query: "refund", TopK: 50, Mode: "hybrid", EfSearch: 40}, queryVector)
		if err != nil {
			t.Fatalf("Search: %v", err)
		}
		for _, result := range results {
			if strings.HasPrefix(result.ChunkID, "chunk-"+otherDoc.ID) {
				t.Fatal("cross-tenant chunk leaked into results")
			}
		}
	})

	t.Run("topK bounds results", func(t *testing.T) {
		results, err := repo.Search(ctx, kb, SearchRequest{Query: "refund", TopK: 1, Mode: "hybrid", EfSearch: 40}, queryVector)
		if err != nil {
			t.Fatalf("Search: %v", err)
		}
		if len(results) != 1 {
			t.Fatalf("results = %d, want 1", len(results))
		}
	})
}

func TestUpsertValidation(t *testing.T) {
	tests := []struct {
		name    string
		mutate  func(*UpsertKnowledgeBaseRequest)
		wantErr bool
	}{
		{"defaults are valid", func(r *UpsertKnowledgeBaseRequest) {}, false},
		{"dims above column limit", func(r *UpsertKnowledgeBaseRequest) { r.EmbeddingDims = 3072 }, true},
		{"unknown provider", func(r *UpsertKnowledgeBaseRequest) { r.EmbeddingProvider = "vertex" }, true},
		{"model/provider mismatch", func(r *UpsertKnowledgeBaseRequest) {
			r.EmbeddingProvider = "google"
			r.EmbeddingModel = "openai/text-embedding-3-small"
		}, true},
		{"overlap >= chunk size", func(r *UpsertKnowledgeBaseRequest) { r.ChunkSize = 50; r.ChunkOverlap = 50 }, true},
		{"google config valid", func(r *UpsertKnowledgeBaseRequest) {
			r.EmbeddingProvider = "google"
			r.EmbeddingModel = "google/gemini-embedding-001"
			r.EmbeddingDims = 768
		}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := UpsertKnowledgeBaseRequest{Name: "KB"}
			req.applyDefaults()
			tt.mutate(&req)
			err := req.Validate()
			if (err != nil) != tt.wantErr {
				t.Fatalf("Validate() = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
