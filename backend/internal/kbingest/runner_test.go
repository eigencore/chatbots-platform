package kbingest_test

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

func TestChunk(t *testing.T) {
	tests := []struct {
		name    string
		text    string
		size    int
		overlap int
		want    []string
	}{
		{"empty", "   ", 5, 1, nil},
		{"single chunk", "one two three", 5, 1, []string{"one two three"}},
		{"exact fit", "a b c d e", 5, 0, []string{"a b c d e"}},
		{
			"overlap carries context", "a b c d e f g h", 4, 2,
			[]string{"a b c d", "c d e f", "e f g h"},
		},
		{
			"no overlap", "a b c d e f", 3, 0,
			[]string{"a b c", "d e f"},
		},
		{
			"overlap >= size clamped", "a b c d", 2, 5,
			[]string{"a b", "b c", "c d"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := kbingest.Chunk(tt.text, tt.size, tt.overlap)
			if len(got) != len(tt.want) {
				t.Fatalf("kbingest.Chunk() = %v, want %v", got, tt.want)
			}
			for i := range tt.want {
				if got[i] != tt.want[i] {
					t.Fatalf("chunk[%d] = %q, want %q", i, got[i], tt.want[i])
				}
			}
		})
	}
}

// fakeEmbedder returns deterministic vectors: v[0] counts "alpha", v[1]
// counts "beta". failures > 0 makes the next calls fail (retry testing).
type fakeEmbedder struct {
	calls    int
	failures int
}

func (f *fakeEmbedder) ID() string { return "openai" }

func (f *fakeEmbedder) Embed(_ context.Context, req llmruntime.EmbedRequest) ([][]float32, error) {
	f.calls++
	if f.failures > 0 {
		f.failures--
		return nil, errors.New("embedding provider unavailable")
	}
	vectors := make([][]float32, 0, len(req.Inputs))
	for _, input := range req.Inputs {
		vectors = append(vectors, []float32{
			float32(strings.Count(input, "alpha")),
			float32(strings.Count(input, "beta")),
			1, // keeps zero-input vectors non-degenerate
		})
	}
	return vectors, nil
}

func newKBFixture(t *testing.T, workspaceID string, chunkSize, chunkOverlap int) (knowledgebases.Repository, knowledgebases.KnowledgeBase) {
	t.Helper()
	pool := testdb.Pool(t)
	repo := knowledgebases.NewRepository(pool)
	kb, err := repo.Create(context.Background(), workspaceID, knowledgebases.UpsertKnowledgeBaseRequest{
		Name: "Ingest KB " + workspaceID, ChunkSize: chunkSize, ChunkOverlap: chunkOverlap,
	})
	if err != nil {
		t.Fatalf("create kb: %v", err)
	}
	return repo, kb
}

func TestIngestDocument(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	repo, kb := newKBFixture(t, workspaceID, 4, 1)
	embedder := &fakeEmbedder{}
	runner := kbingest.NewRunner(pool, llmruntime.EmbedderSet{"openai": embedder})

	doc, err := repo.CreateDocument(ctx, workspaceID, kb.ID, knowledgebases.CreateDocumentRequest{
		Title:   "Alpha doc",
		Content: "alpha one two three alpha five six seven",
	})
	if err != nil {
		t.Fatalf("create document: %v", err)
	}

	if err := runner.IngestDocument(ctx, doc.ID, false); err != nil {
		t.Fatalf("IngestDocument: %v", err)
	}

	t.Run("chunks written with embeddings", func(t *testing.T) {
		var count int
		if err := pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM kb_chunks WHERE document_id = $1 AND embedding IS NOT NULL
		`, doc.ID).Scan(&count); err != nil {
			t.Fatalf("count chunks: %v", err)
		}
		// 8 words, size 4 overlap 1 -> step 3 -> chunks at 0,3,6 = 3 chunks.
		if count != 3 {
			t.Fatalf("chunks = %d, want 3", count)
		}
	})

	t.Run("document settled ready", func(t *testing.T) {
		docs, err := repo.ListDocuments(ctx, workspaceID, kb.ID)
		if err != nil {
			t.Fatalf("list documents: %v", err)
		}
		if docs[0].Status != "ready" || docs[0].ChunkCount != 3 {
			t.Fatalf("doc = %s/%d, want ready/3", docs[0].Status, docs[0].ChunkCount)
		}
	})

	t.Run("kb counters updated", func(t *testing.T) {
		fresh, err := repo.Get(ctx, workspaceID, kb.ID)
		if err != nil {
			t.Fatalf("get kb: %v", err)
		}
		if fresh.ChunkCount != 3 || fresh.LastIndexedAt == nil || fresh.Status != "ready" {
			t.Fatalf("kb = chunks %d status %s lastIndexed %v", fresh.ChunkCount, fresh.Status, fresh.LastIndexedAt)
		}
	})

	t.Run("re-delivery is idempotent", func(t *testing.T) {
		callsBefore := embedder.calls
		if err := runner.IngestDocument(ctx, doc.ID, false); err != nil {
			t.Fatalf("re-delivered IngestDocument: %v", err)
		}
		if embedder.calls != callsBefore {
			t.Fatal("a settled document must not be re-embedded")
		}
	})

	t.Run("duplicate content rejected at creation", func(t *testing.T) {
		_, err := repo.CreateDocument(ctx, workspaceID, kb.ID, knowledgebases.CreateDocumentRequest{
			Title:   "Alpha doc copy",
			Content: "alpha one two three alpha five six seven",
		})
		if !errors.Is(err, knowledgebases.ErrDuplicateContent) {
			t.Fatalf("err = %v, want ErrDuplicateContent", err)
		}
	})
}

func TestIngestDocumentFailurePath(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	repo, kb := newKBFixture(t, workspaceID, 100, 10)
	embedder := &fakeEmbedder{failures: 2}
	runner := kbingest.NewRunner(pool, llmruntime.EmbedderSet{"openai": embedder})

	doc, err := repo.CreateDocument(ctx, workspaceID, kb.ID, knowledgebases.CreateDocumentRequest{
		Title: "Failing doc", Content: "beta content that will fail",
	})
	if err != nil {
		t.Fatalf("create document: %v", err)
	}

	docStatus := func() (string, *string) {
		t.Helper()
		docs, err := repo.ListDocuments(ctx, workspaceID, kb.ID)
		if err != nil {
			t.Fatalf("list documents: %v", err)
		}
		return docs[0].Status, docs[0].ErrorMessage
	}

	t.Run("retryable failure returns to pending", func(t *testing.T) {
		if err := runner.IngestDocument(ctx, doc.ID, false); err == nil {
			t.Fatal("expected embedding failure")
		}
		status, errorMessage := docStatus()
		if status != "pending" || errorMessage == nil {
			t.Fatalf("doc = %s/%v, want pending with error", status, errorMessage)
		}
	})

	t.Run("final attempt dead-letters", func(t *testing.T) {
		if err := runner.IngestDocument(ctx, doc.ID, true); err == nil {
			t.Fatal("expected embedding failure")
		}
		status, _ := docStatus()
		if status != "dead_lettered" {
			t.Fatalf("doc status = %s, want dead_lettered", status)
		}
	})

	t.Run("succeeds after failures clear", func(t *testing.T) {
		// dead_lettered is not 'ready', so a manual re-run re-processes.
		if err := runner.IngestDocument(ctx, doc.ID, false); err != nil {
			t.Fatalf("IngestDocument: %v", err)
		}
		status, errorMessage := docStatus()
		if status != "ready" || errorMessage != nil {
			t.Fatalf("doc = %s/%v, want ready with no error", status, errorMessage)
		}
	})
}

func TestReembed(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	repo, kb := newKBFixture(t, workspaceID, 100, 10)
	embedder := &fakeEmbedder{}
	runner := kbingest.NewRunner(pool, llmruntime.EmbedderSet{"openai": embedder})

	doc, err := repo.CreateDocument(ctx, workspaceID, kb.ID, knowledgebases.CreateDocumentRequest{
		Title: "Reembed doc", Content: "alpha beta gamma",
	})
	if err != nil {
		t.Fatalf("create document: %v", err)
	}
	if err := runner.IngestDocument(ctx, doc.ID, false); err != nil {
		t.Fatalf("IngestDocument: %v", err)
	}

	// Simulate a model change on the KB config.
	newModel := "openai/text-embedding-3-large"
	if _, err := pool.Exec(ctx, `
		UPDATE knowledge_bases SET embedding_model = $2 WHERE id = $1
	`, kb.ID, newModel); err != nil {
		t.Fatalf("update kb model: %v", err)
	}

	if err := runner.Reembed(ctx, kb.ID); err != nil {
		t.Fatalf("Reembed: %v", err)
	}

	var stale int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM kb_chunks WHERE kb_id = $1 AND embedding_model <> $2
	`, kb.ID, newModel).Scan(&stale); err != nil {
		t.Fatalf("count stale: %v", err)
	}
	if stale != 0 {
		t.Fatalf("stale chunks = %d, want 0", stale)
	}

	t.Run("second sweep is a no-op", func(t *testing.T) {
		calls := embedder.calls
		if err := runner.Reembed(ctx, kb.ID); err != nil {
			t.Fatalf("Reembed: %v", err)
		}
		if embedder.calls != calls {
			t.Fatal("no chunks were stale; embedder must not be called")
		}
	})
}

func TestEncodeVectorPads(t *testing.T) {
	literal := kbingest.EncodeVector([]float32{1.5, -2})
	if !strings.HasPrefix(literal, "[1.5,-2,0,0,") || !strings.HasSuffix(literal, ",0]") {
		t.Fatalf("unexpected literal prefix/suffix: %.40s...%s", literal, literal[len(literal)-8:])
	}
	if got := strings.Count(literal, ",") + 1; got != kbingest.ChunkDims {
		t.Fatalf("dims = %d, want %d", got, kbingest.ChunkDims)
	}
}

func TestIngestUnknownDocumentSettles(t *testing.T) {
	pool := testdb.Pool(t)
	runner := kbingest.NewRunner(pool, llmruntime.EmbedderSet{})
	if err := runner.IngestDocument(context.Background(), fmt.Sprintf("kbdoc_missing_%d", 1), false); err != nil {
		t.Fatalf("deleted document must settle silently, got %v", err)
	}
}
