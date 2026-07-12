package nativetools

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5/pgxpool"
)

type fakeEmbedder struct{ vec []float32 }

func (f fakeEmbedder) ID() string { return "openai" }

func (f fakeEmbedder) Embed(_ context.Context, req llmruntime.EmbedRequest) ([][]float32, error) {
	out := make([][]float32, len(req.Inputs))
	for i := range out {
		out[i] = f.vec
	}
	return out, nil
}

func newKB(t *testing.T, pool *pgxpool.Pool, ws, name string) knowledgebases.KnowledgeBase {
	t.Helper()
	kb, err := knowledgebases.NewRepository(pool).Create(context.Background(), ws,
		knowledgebases.UpsertKnowledgeBaseRequest{Name: name})
	if err != nil {
		t.Fatalf("create kb: %v", err)
	}
	return kb
}

func newDocWithChunk(t *testing.T, pool *pgxpool.Pool, ws string, kb knowledgebases.KnowledgeBase,
	content string, vector []float32) knowledgebases.Document {
	t.Helper()
	ctx := context.Background()
	doc, err := knowledgebases.NewRepository(pool).CreateDocument(ctx, ws, kb.ID,
		knowledgebases.CreateDocumentRequest{Title: "Doc " + kb.Slug, Content: content})
	if err != nil {
		t.Fatalf("create doc: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO kb_chunks (id, workspace_id, kb_id, document_id, chunk_index, content,
			token_count, embedding, embedding_model)
		VALUES ($1,$2,$3,$4,0,$5,$6,$7::halfvec,'openai/text-embedding-3-small')
	`, "chunk-"+doc.ID, ws, kb.ID, doc.ID, content, len(strings.Fields(content)),
		kbingest.EncodeVector(vector)); err != nil {
		t.Fatalf("insert chunk: %v", err)
	}
	return doc
}

func TestKBSearchExecute(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	kb1 := newKB(t, pool, ws, "KB One "+ws)
	kb2 := newKB(t, pool, ws, "KB Two "+ws)
	doc1 := newDocWithChunk(t, pool, ws, kb1, "refund policy for premium plans", []float32{1, 0, 0})
	newDocWithChunk(t, pool, ws, kb2, "shipping and refund windows", []float32{1, 0.2, 0})

	tool := NewKBSearch(pool, llmruntime.EmbedderSet{"openai": fakeEmbedder{vec: []float32{1, 0, 0}}})
	allowed := []string{kb1.ID, kb2.ID}

	t.Run("query is required", func(t *testing.T) {
		_, err := tool.Execute(ctx, ws, map[string]any{AllowedKnowledgeBaseIDsArg: allowed})
		if err == nil || !strings.Contains(err.Error(), "query is required") {
			t.Fatalf("error = %v, want query-required", err)
		}
	})

	t.Run("fails without attached knowledge bases", func(t *testing.T) {
		_, err := tool.Execute(ctx, ws, map[string]any{"query": "refund"})
		if err == nil || !strings.Contains(err.Error(), "no knowledge bases are attached") {
			t.Fatalf("error = %v, want no-attached-KBs", err)
		}
	})

	t.Run("rejects an unattached knowledgeBaseId", func(t *testing.T) {
		_, err := tool.Execute(ctx, ws, map[string]any{
			"query": "refund", "knowledgeBaseId": "kb_other",
			AllowedKnowledgeBaseIDsArg: allowed,
		})
		if err == nil || !strings.Contains(err.Error(), "is not attached") {
			t.Fatalf("error = %v, want not-attached", err)
		}
	})

	t.Run("searches all attached KBs and merges by score", func(t *testing.T) {
		result, err := tool.Execute(ctx, ws, map[string]any{
			"query":                    "refund",
			AllowedKnowledgeBaseIDsArg: allowed,
		})
		if err != nil {
			t.Fatalf("Execute: %v", err)
		}
		output, ok := result.(kbSearchOutput)
		if !ok {
			t.Fatalf("result type = %T", result)
		}
		if len(output.Results) != 2 {
			t.Fatalf("results = %d, want 2 (one per KB)", len(output.Results))
		}
		kbSeen := map[string]bool{}
		for i, r := range output.Results {
			kbSeen[r.KnowledgeBaseID] = true
			if r.DocumentID == "" || r.DocumentName == "" || r.Content == "" || r.ChunkID == "" {
				t.Fatalf("result %d has empty fields: %+v", i, r)
			}
			if i > 0 && output.Results[i].Score > output.Results[i-1].Score {
				t.Fatalf("results not sorted by score: %+v", output.Results)
			}
		}
		if !kbSeen[kb1.ID] || !kbSeen[kb2.ID] {
			t.Fatalf("results missing a KB: %+v", output.Results)
		}
	})

	t.Run("restricts to the requested KB", func(t *testing.T) {
		result, err := tool.Execute(ctx, ws, map[string]any{
			"query": "refund", "knowledgeBaseId": kb1.ID,
			AllowedKnowledgeBaseIDsArg: allowed,
		})
		if err != nil {
			t.Fatalf("Execute: %v", err)
		}
		output := result.(kbSearchOutput)
		if len(output.Results) != 1 || output.Results[0].KnowledgeBaseID != kb1.ID {
			t.Fatalf("results = %+v, want only kb1", output.Results)
		}
		if output.Results[0].DocumentID != doc1.ID {
			t.Fatalf("documentId = %q, want %q", output.Results[0].DocumentID, doc1.ID)
		}
	})

	t.Run("skips archived KBs, errors when none remain", func(t *testing.T) {
		if err := knowledgebases.NewRepository(pool).Delete(ctx, ws, kb2.ID); err != nil {
			t.Fatalf("archive kb2: %v", err)
		}
		result, err := tool.Execute(ctx, ws, map[string]any{
			"query": "refund", AllowedKnowledgeBaseIDsArg: allowed,
		})
		if err != nil {
			t.Fatalf("Execute with one archived KB: %v", err)
		}
		if got := result.(kbSearchOutput).Results; len(got) != 1 || got[0].KnowledgeBaseID != kb1.ID {
			t.Fatalf("results = %+v, want only kb1 after archiving kb2", got)
		}

		_, err = tool.Execute(ctx, ws, map[string]any{
			"query": "refund", AllowedKnowledgeBaseIDsArg: []string{kb2.ID},
		})
		if err == nil || !strings.Contains(err.Error(), "none of the attached knowledge bases exist") {
			t.Fatalf("error = %v, want none-exist", err)
		}
	})

	t.Run("cross-workspace KBs are invisible", func(t *testing.T) {
		otherWS := testdb.NewWorkspace(t, pool)
		otherKB := newKB(t, pool, otherWS, "Other KB "+otherWS)
		newDocWithChunk(t, pool, otherWS, otherKB, "refund policy", []float32{1, 0, 0})
		// The tool runs for workspace ws; the other workspace's KB id resolves
		// to not-found and the call fails instead of leaking data.
		_, err := tool.Execute(ctx, ws, map[string]any{
			"query": "refund", AllowedKnowledgeBaseIDsArg: []string{otherKB.ID},
		})
		if err == nil {
			t.Fatal("expected an error for a cross-workspace KB id")
		}
	})
}

func TestIntArg(t *testing.T) {
	tests := []struct {
		name     string
		args     map[string]any
		want     int
		wantErr  bool
		fallback int
	}{
		{"absent uses fallback", map[string]any{}, 8, false, 8},
		{"float64 (json decode)", map[string]any{"topK": float64(12)}, 12, false, 8},
		{"int", map[string]any{"topK": 3}, 3, false, 8},
		{"string is rejected", map[string]any{"topK": "5"}, 0, true, 8},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := intArg(tt.args, "topK", tt.fallback)
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err == nil && got != tt.want {
				t.Fatalf("got %d, want %d", got, tt.want)
			}
		})
	}
}

func TestKBSearchTopKBounds(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	kb := newKB(t, pool, ws, "Bounds KB "+ws)
	doc, err := knowledgebases.NewRepository(pool).CreateDocument(ctx, ws, kb.ID,
		knowledgebases.CreateDocumentRequest{Title: "Bounds Doc", Content: "seed"})
	if err != nil {
		t.Fatalf("create doc: %v", err)
	}
	for i := 0; i < 25; i++ {
		if _, err := pool.Exec(ctx, `
			INSERT INTO kb_chunks (id, workspace_id, kb_id, document_id, chunk_index, content,
				token_count, embedding, embedding_model)
			VALUES ($1,$2,$3,$4,$5,$6,2,$7::halfvec,'openai/text-embedding-3-small')
		`, "chunk-"+doc.ID+"-"+strconv.Itoa(i), ws, kb.ID, doc.ID, i, "refund chunk "+strconv.Itoa(i),
			kbingest.EncodeVector([]float32{1, float32(i) * 0.01, 0})); err != nil {
			t.Fatalf("insert chunk %d: %v", i, err)
		}
	}

	tool := NewKBSearch(pool, llmruntime.EmbedderSet{"openai": fakeEmbedder{vec: []float32{1, 0, 0}}})
	result, err := tool.Execute(ctx, ws, map[string]any{
		"query": "refund", "topK": float64(100),
		AllowedKnowledgeBaseIDsArg: []string{kb.ID},
	})
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if got := len(result.(kbSearchOutput).Results); got > 20 {
		t.Fatalf("results = %d, want capped at 20", got)
	}
}
