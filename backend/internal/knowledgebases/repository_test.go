package knowledgebases

import (
	"context"
	"fmt"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5"
)

func TestIsNotFound(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{name: "bare ErrNoRows", err: pgx.ErrNoRows, want: true},
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get knowledge base: %w", pgx.ErrNoRows), want: true},
		{name: "other error", err: fmt.Errorf("boom"), want: false},
		{name: "nil", err: nil, want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsNotFound(tt.err); got != tt.want {
				t.Fatalf("IsNotFound(%v) = %v, want %v", tt.err, got, tt.want)
			}
		})
	}
}

func TestRepositoryCRUD(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	repo := NewRepository(pool)
	ctx := context.Background()

	created, err := repo.Create(ctx, ws, UpsertKnowledgeBaseRequest{Name: "  Support Docs  "})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("create applies defaults", func(t *testing.T) {
		if created.Name != "Support Docs" {
			t.Fatalf("created name = %q, want trimmed %q", created.Name, "Support Docs")
		}
		if created.Slug != "support-docs" {
			t.Fatalf("created slug = %q, want %q", created.Slug, "support-docs")
		}
		if created.Source != "documents" || created.Status != "draft" {
			t.Fatalf("created (source, status) = (%q, %q), want (documents, draft)", created.Source, created.Status)
		}
		if created.VectorStore != "pgvector" {
			t.Fatalf("created vectorStore = %q, want pgvector", created.VectorStore)
		}
		if created.Tags == nil || len(created.Tags) != 0 {
			t.Fatalf("created tags = %#v, want empty non-nil slice", created.Tags)
		}
		if created.AgentIDs == nil || len(created.AgentIDs) != 0 {
			t.Fatalf("created agentIds = %#v, want empty non-nil slice", created.AgentIDs)
		}
		if created.DocumentCount != 0 || created.ChunkCount != 0 {
			t.Fatalf("created counts = (%d, %d), want (0, 0)", created.DocumentCount, created.ChunkCount)
		}
		if created.LastIndexedAt != nil {
			t.Fatalf("created lastIndexedAt = %v, want nil", created.LastIndexedAt)
		}
	})

	t.Run("update replaces mutable fields and keeps slug", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertKnowledgeBaseRequest{
			Slug:           "attempted-slug-change",
			Name:           "Support Docs v2",
			Description:    "FAQ corpus",
			Source:         "website",
			Status:         "ready",
			EmbeddingModel: "text-embedding-3-small",
			Owner:          "alejandro",
			Tags:           []string{"faq"},
			AgentIDs:       []string{"agent_1"},
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.Name != "Support Docs v2" || updated.Description != "FAQ corpus" ||
			updated.Source != "website" || updated.Status != "ready" ||
			updated.EmbeddingModel != "text-embedding-3-small" || updated.Owner != "alejandro" {
			t.Fatalf("updated fields = %+v", updated)
		}
		if len(updated.Tags) != 1 || updated.Tags[0] != "faq" {
			t.Fatalf("updated tags = %#v, want [faq]", updated.Tags)
		}
		if len(updated.AgentIDs) != 1 || updated.AgentIDs[0] != "agent_1" {
			t.Fatalf("updated agentIds = %#v, want [agent_1]", updated.AgentIDs)
		}
		if updated.Slug != created.Slug {
			t.Fatalf("slug changed on update: %q -> %q", created.Slug, updated.Slug)
		}
		if updated.VectorStore != "pgvector" {
			t.Fatalf("updated vectorStore = %q, want pgvector", updated.VectorStore)
		}

		// Full replacement: omitting arrays resets them to empty.
		reset, err := repo.Update(ctx, ws, created.ID, UpsertKnowledgeBaseRequest{Name: "Support Docs v2"})
		if err != nil {
			t.Fatalf("Update() reset error = %v", err)
		}
		if reset.Tags == nil || len(reset.Tags) != 0 || reset.AgentIDs == nil || len(reset.AgentIDs) != 0 {
			t.Fatalf("reset arrays = (%#v, %#v), want empty non-nil slices", reset.Tags, reset.AgentIDs)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "kb_missing", UpsertKnowledgeBaseRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("document lifecycle", func(t *testing.T) {
		doc, err := repo.CreateDocument(ctx, ws, created.ID, CreateDocumentRequest{Title: "  Refund policy  ", Content: "Refunds within 30 days."})
		if err != nil {
			t.Fatalf("CreateDocument() error = %v", err)
		}
		if doc.Title != "Refund policy" {
			t.Fatalf("doc title = %q, want trimmed %q", doc.Title, "Refund policy")
		}
		if doc.MimeType != "text/plain" || doc.Status != "pending" {
			t.Fatalf("doc (mimeType, status) = (%q, %q), want (text/plain, pending)", doc.MimeType, doc.Status)
		}
		if doc.KnowledgeBaseID != created.ID {
			t.Fatalf("doc knowledgeBaseId = %q, want %q", doc.KnowledgeBaseID, created.ID)
		}

		kb, err := repo.Get(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Get() error = %v", err)
		}
		if kb.DocumentCount != 1 {
			t.Fatalf("documentCount = %d, want 1", kb.DocumentCount)
		}

		docs, err := repo.ListDocuments(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("ListDocuments() error = %v", err)
		}
		if len(docs) != 1 || docs[0].ID != doc.ID {
			t.Fatalf("ListDocuments() = %#v, want the created document", docs)
		}

		if err := repo.DeleteDocument(ctx, ws, created.ID, doc.ID); err != nil {
			t.Fatalf("DeleteDocument() error = %v", err)
		}
		docs, err = repo.ListDocuments(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("ListDocuments() after delete error = %v", err)
		}
		if len(docs) != 0 {
			t.Fatalf("ListDocuments() after delete returned %d documents, want 0", len(docs))
		}
		kb, err = repo.Get(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Get() after doc delete error = %v", err)
		}
		if kb.DocumentCount != 0 {
			t.Fatalf("documentCount after delete = %d, want 0", kb.DocumentCount)
		}

		if err := repo.DeleteDocument(ctx, ws, created.ID, doc.ID); !IsNotFound(err) {
			t.Fatalf("second DeleteDocument() error = %v, want not-found", err)
		}
	})

	t.Run("delete of unknown document is not found", func(t *testing.T) {
		if err := repo.DeleteDocument(ctx, ws, created.ID, "kbdoc_missing"); !IsNotFound(err) {
			t.Fatalf("DeleteDocument() error = %v, want not-found", err)
		}
	})

	t.Run("documents of unknown knowledge base are not found", func(t *testing.T) {
		if _, err := repo.ListDocuments(ctx, ws, "kb_missing"); !IsNotFound(err) {
			t.Fatalf("ListDocuments() error = %v, want not-found", err)
		}
		if _, err := repo.CreateDocument(ctx, ws, "kb_missing", CreateDocumentRequest{Title: "x"}); !IsNotFound(err) {
			t.Fatalf("CreateDocument() error = %v, want not-found", err)
		}
	})

	t.Run("delete archives and hides the knowledge base", func(t *testing.T) {
		if err := repo.Delete(ctx, ws, created.ID); err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if _, err := repo.Get(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("Get() after delete error = %v, want not-found", err)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		if len(list) != 0 {
			t.Fatalf("List() after delete returned %d knowledge bases, want 0", len(list))
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
