package knowledgebases

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

const selectKnowledgeBase = `
	SELECT kb.id, kb.workspace_id, kb.slug, kb.name, kb.description, kb.source, kb.status,
		kb.embedding_model, kb.vector_store, kb.owner, kb.tags, kb.agent_ids,
		(SELECT COUNT(*) FROM kb_documents d WHERE d.knowledge_base_id = kb.id),
		kb.chunk_count, kb.last_indexed_at, kb.created_at, kb.updated_at
	FROM knowledge_bases kb
`

func (r Repository) List(ctx context.Context, workspaceID string) ([]KnowledgeBase, error) {
	rows, err := r.pool.Query(ctx, selectKnowledgeBase+`
		WHERE kb.workspace_id = $1 AND kb.status <> 'archived'
		ORDER BY kb.updated_at DESC, kb.name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	bases := make([]KnowledgeBase, 0)
	for rows.Next() {
		var kb KnowledgeBase
		if err := scanKnowledgeBase(rows, &kb); err != nil {
			return nil, err
		}
		bases = append(bases, kb)
	}

	return bases, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, kbID string) (KnowledgeBase, error) {
	var kb KnowledgeBase
	row := r.pool.QueryRow(ctx, selectKnowledgeBase+`
		WHERE kb.workspace_id = $1 AND kb.id = $2 AND kb.status <> 'archived'
	`, workspaceID, kbID)
	if err := scanKnowledgeBase(row, &kb); err != nil {
		return KnowledgeBase{}, err
	}
	return kb, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertKnowledgeBaseRequest) (KnowledgeBase, error) {
	kbID, err := id.New("kb")
	if err != nil {
		return KnowledgeBase{}, err
	}

	req.applyDefaults()

	// vector_store is always 'pgvector' (schema default), never settable.
	_, err = r.pool.Exec(ctx, `
		INSERT INTO knowledge_bases (id, workspace_id, slug, name, description, source, status,
			embedding_model, owner, tags, agent_ids)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
	`, kbID, workspaceID, req.Slug, req.Name, req.Description, req.Source, req.Status,
		req.EmbeddingModel, req.Owner, req.Tags, req.AgentIDs)
	if err != nil {
		return KnowledgeBase{}, err
	}

	kb, err := r.Get(ctx, workspaceID, kbID)
	if err != nil {
		return KnowledgeBase{}, fmt.Errorf("created knowledge base was not found: %w", err)
	}
	return kb, nil
}

// Update replaces the mutable fields. Slug and vector_store are immutable.
func (r Repository) Update(ctx context.Context, workspaceID string, kbID string, req UpsertKnowledgeBaseRequest) (KnowledgeBase, error) {
	req.applyDefaults()

	tag, err := r.pool.Exec(ctx, `
		UPDATE knowledge_bases
		SET name=$1, description=$2, source=$3, status=$4, embedding_model=$5, owner=$6,
			tags=$7, agent_ids=$8, updated_at=NOW()
		WHERE workspace_id=$9 AND id=$10 AND status <> 'archived'
	`, req.Name, req.Description, req.Source, req.Status, req.EmbeddingModel, req.Owner,
		req.Tags, req.AgentIDs, workspaceID, kbID)
	if err != nil {
		return KnowledgeBase{}, err
	}
	if tag.RowsAffected() == 0 {
		return KnowledgeBase{}, pgx.ErrNoRows
	}

	kb, err := r.Get(ctx, workspaceID, kbID)
	if err != nil {
		return KnowledgeBase{}, fmt.Errorf("updated knowledge base was not found: %w", err)
	}
	return kb, nil
}

// Delete soft-deletes by archiving. Archived knowledge bases are excluded from
// reads, so archiving an already-archived id reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, kbID string) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE knowledge_bases SET status='archived', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
	`, workspaceID, kbID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return nil
}

// ListDocuments returns the documents of a knowledge base, newest first. It
// reports pgx.ErrNoRows when the knowledge base does not exist in the
// workspace (or is archived).
func (r Repository) ListDocuments(ctx context.Context, workspaceID string, kbID string) ([]Document, error) {
	var exists bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM knowledge_bases WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
		)
	`, workspaceID, kbID).Scan(&exists)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, pgx.ErrNoRows
	}

	rows, err := r.pool.Query(ctx, `
		SELECT id, knowledge_base_id, title, source_uri, mime_type, content, status, created_at, updated_at
		FROM kb_documents
		WHERE knowledge_base_id = $1
		ORDER BY created_at DESC, id ASC
	`, kbID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	docs := make([]Document, 0)
	for rows.Next() {
		var doc Document
		if err := rows.Scan(&doc.ID, &doc.KnowledgeBaseID, &doc.Title, &doc.SourceURI, &doc.MimeType,
			&doc.Content, &doc.Status, &doc.CreatedAt, &doc.UpdatedAt); err != nil {
			return nil, err
		}
		docs = append(docs, doc)
	}

	return docs, rows.Err()
}

// CreateDocument inserts a document under the knowledge base. It reports
// pgx.ErrNoRows when the knowledge base does not exist in the workspace.
func (r Repository) CreateDocument(ctx context.Context, workspaceID string, kbID string, req CreateDocumentRequest) (Document, error) {
	docID, err := id.New("kbdoc")
	if err != nil {
		return Document{}, err
	}

	req.applyDefaults()

	var doc Document
	err = r.pool.QueryRow(ctx, `
		INSERT INTO kb_documents (id, knowledge_base_id, title, source_uri, mime_type, content, status)
		SELECT $1, $2, $3, $4, $5, $6, 'pending'
		WHERE EXISTS (
			SELECT 1 FROM knowledge_bases WHERE workspace_id=$7 AND id=$2 AND status <> 'archived'
		)
		RETURNING id, knowledge_base_id, title, source_uri, mime_type, content, status, created_at, updated_at
	`, docID, kbID, req.Title, req.SourceURI, req.MimeType, req.Content, workspaceID).Scan(
		&doc.ID, &doc.KnowledgeBaseID, &doc.Title, &doc.SourceURI, &doc.MimeType,
		&doc.Content, &doc.Status, &doc.CreatedAt, &doc.UpdatedAt,
	)
	if err != nil {
		return Document{}, err
	}
	return doc, nil
}

// DeleteDocument hard-deletes a document. It reports pgx.ErrNoRows when the
// document does not exist under that knowledge base in the workspace.
func (r Repository) DeleteDocument(ctx context.Context, workspaceID string, kbID string, docID string) error {
	tag, err := r.pool.Exec(ctx, `
		DELETE FROM kb_documents d
		USING knowledge_bases kb
		WHERE d.id = $1 AND d.knowledge_base_id = $2
			AND kb.id = d.knowledge_base_id AND kb.workspace_id = $3 AND kb.status <> 'archived'
	`, docID, kbID, workspaceID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return nil
}

type kbScanner interface {
	Scan(dest ...any) error
}

func scanKnowledgeBase(row kbScanner, kb *KnowledgeBase) error {
	return row.Scan(
		&kb.ID, &kb.WorkspaceID, &kb.Slug, &kb.Name, &kb.Description, &kb.Source, &kb.Status,
		&kb.EmbeddingModel, &kb.VectorStore, &kb.Owner, &kb.Tags, &kb.AgentIDs,
		&kb.DocumentCount, &kb.ChunkCount, &kb.LastIndexedAt, &kb.CreatedAt, &kb.UpdatedAt,
	)
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func (r *UpsertKnowledgeBaseRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Source == "" {
		r.Source = "documents"
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.AgentIDs == nil {
		r.AgentIDs = []string{}
	}
}

func (r *CreateDocumentRequest) applyDefaults() {
	r.Title = strings.TrimSpace(r.Title)
	if r.MimeType == "" {
		r.MimeType = "text/plain"
	}
}
