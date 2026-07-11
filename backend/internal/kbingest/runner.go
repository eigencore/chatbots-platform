package kbingest

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/safehttp"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ChunkDims is the fixed dimensionality of the kb_chunks.embedding column
// (halfvec(1536)). Lower-dim model outputs are zero-padded, which preserves
// cosine similarity exactly.
const ChunkDims = 1536

// embedBatchSize honors the design rule: embed in batches of at most 100
// chunks per provider request.
const embedBatchSize = 100

type Runner struct {
	pool      *pgxpool.Pool
	embedders llmruntime.EmbedderSet
}

func NewRunner(pool *pgxpool.Pool, embedders llmruntime.EmbedderSet) *Runner {
	return &Runner{pool: pool, embedders: embedders}
}

type documentState struct {
	ID           string
	KBID         string
	WorkspaceID  string
	Status       string
	SourceType   string
	SourceURI    string
	Content      string
	EmbedModel   string
	EmbedDims    int
	ChunkSize    int
	ChunkOverlap int
}

// IngestDocument processes one kb.ingest_document task. Idempotent: a
// deleted document or an already-ready one settles silently; a re-delivered
// task re-processes safely because chunks are replaced atomically.
func (r *Runner) IngestDocument(ctx context.Context, documentID string, finalAttempt bool) error {
	state, err := r.loadDocument(ctx, documentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // document deleted since enqueue
	}
	if err != nil {
		return err
	}
	if state.Status == "ready" {
		return nil // settled (re-delivered task)
	}

	if _, err := r.pool.Exec(ctx, `
		UPDATE kb_documents SET status = 'processing', updated_at = NOW() WHERE id = $1
	`, documentID); err != nil {
		return err
	}

	if ingestErr := r.ingest(ctx, state); ingestErr != nil {
		status := "pending" // back to the queue's retry cycle
		if finalAttempt {
			status = "dead_lettered"
		}
		if _, err := r.pool.Exec(ctx, `
			UPDATE kb_documents SET status = $2, error_message = $3, updated_at = NOW() WHERE id = $1
		`, documentID, status, ingestErr.Error()); err != nil {
			return errors.Join(ingestErr, err)
		}
		return ingestErr
	}
	return nil
}

func (r *Runner) loadDocument(ctx context.Context, documentID string) (documentState, error) {
	var state documentState
	err := r.pool.QueryRow(ctx, `
		SELECT d.id, d.knowledge_base_id, d.workspace_id, d.status, d.source_type, d.source_uri, d.content,
			kb.embedding_model, kb.embedding_dims, kb.chunk_size, kb.chunk_overlap
		FROM kb_documents d
		JOIN knowledge_bases kb ON kb.id = d.knowledge_base_id
		WHERE d.id = $1
	`, documentID).Scan(&state.ID, &state.KBID, &state.WorkspaceID, &state.Status, &state.SourceType,
		&state.SourceURI, &state.Content, &state.EmbedModel, &state.EmbedDims, &state.ChunkSize, &state.ChunkOverlap)
	return state, err
}

func (r *Runner) ingest(ctx context.Context, state documentState) error {
	content, err := r.resolveContent(ctx, state)
	if err != nil {
		return err
	}

	chunks := Chunk(content, state.ChunkSize, state.ChunkOverlap)
	if len(chunks) == 0 {
		return fmt.Errorf("document has no ingestible text content")
	}

	// Golden rule: all embedding calls happen before the write transaction —
	// no DB connection is held across a provider call.
	vectors, err := r.embedAll(ctx, state, chunks)
	if err != nil {
		return err
	}

	return r.replaceChunks(ctx, state, chunks, vectors)
}

func (r *Runner) resolveContent(ctx context.Context, state documentState) (string, error) {
	switch state.SourceType {
	case "text":
		return state.Content, nil
	case "url":
		content, err := fetchTextDocument(ctx, state.SourceURI)
		if err != nil {
			return "", err
		}
		// Persist the fetched text so re-chunking and inspection see it.
		if _, err := r.pool.Exec(ctx, `
			UPDATE kb_documents SET content = $2, updated_at = NOW() WHERE id = $1
		`, state.ID, content); err != nil {
			return "", err
		}
		return content, nil
	case "file":
		return "", fmt.Errorf("file ingestion is not implemented yet; upload the text content instead")
	default:
		return "", fmt.Errorf("unsupported source type %q", state.SourceType)
	}
}

func (r *Runner) embedAll(ctx context.Context, state documentState, chunks []string) ([][]float32, error) {
	embedder, err := r.embedders.For(state.EmbedModel)
	if err != nil {
		return nil, err
	}
	vectors := make([][]float32, 0, len(chunks))
	for start := 0; start < len(chunks); start += embedBatchSize {
		end := start + embedBatchSize
		if end > len(chunks) {
			end = len(chunks)
		}
		batch, err := embedder.Embed(ctx, llmruntime.EmbedRequest{
			ModelID: state.EmbedModel,
			Dims:    state.EmbedDims,
			Inputs:  chunks[start:end],
		})
		if err != nil {
			return nil, fmt.Errorf("embed batch %d-%d: %w", start, end, err)
		}
		vectors = append(vectors, batch...)
	}
	if len(vectors) != len(chunks) {
		return nil, fmt.Errorf("embedder returned %d vectors for %d chunks", len(vectors), len(chunks))
	}
	return vectors, nil
}

// replaceChunks swaps the document's chunks atomically and settles the
// document + KB counters in the same transaction.
func (r *Runner) replaceChunks(ctx context.Context, state documentState, chunks []string, vectors [][]float32) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM kb_chunks WHERE document_id = $1`, state.ID); err != nil {
		return err
	}
	for index, chunk := range chunks {
		chunkID, err := id.New("chunk")
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO kb_chunks (id, workspace_id, kb_id, document_id, chunk_index, content,
				token_count, embedding, embedding_model)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8::halfvec,$9)
		`, chunkID, state.WorkspaceID, state.KBID, state.ID, index, chunk,
			TokenCount(chunk), EncodeVector(vectors[index]), state.EmbedModel); err != nil {
			return fmt.Errorf("insert chunk %d: %w", index, err)
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE kb_documents SET status = 'ready', chunk_count = $2, error_message = NULL, updated_at = NOW()
		WHERE id = $1
	`, state.ID, len(chunks)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE knowledge_bases SET
			chunk_count = (SELECT COUNT(*) FROM kb_chunks WHERE kb_id = $1),
			status = CASE WHEN status IN ('draft', 'indexing') THEN 'ready' ELSE status END,
			last_indexed_at = NOW(), updated_at = NOW()
		WHERE id = $1
	`, state.KBID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Reembed refreshes chunks whose embedding_model no longer matches the KB
// config, in bounded batches until none remain.
func (r *Runner) Reembed(ctx context.Context, kbID string) error {
	for {
		var model string
		var dims int
		var workspaceID string
		err := r.pool.QueryRow(ctx, `
			SELECT embedding_model, embedding_dims, workspace_id FROM knowledge_bases WHERE id = $1
		`, kbID).Scan(&model, &dims, &workspaceID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil // KB deleted
		}
		if err != nil {
			return err
		}

		rows, err := r.pool.Query(ctx, `
			SELECT id, content FROM kb_chunks
			WHERE kb_id = $1 AND embedding_model <> $2
			ORDER BY id LIMIT $3
		`, kbID, model, embedBatchSize)
		if err != nil {
			return err
		}
		ids := make([]string, 0, embedBatchSize)
		contents := make([]string, 0, embedBatchSize)
		for rows.Next() {
			var chunkID, content string
			if err := rows.Scan(&chunkID, &content); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, chunkID)
			contents = append(contents, content)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(ids) == 0 {
			_, err := r.pool.Exec(ctx, `
				UPDATE knowledge_bases SET last_indexed_at = NOW(), updated_at = NOW() WHERE id = $1
			`, kbID)
			return err
		}

		embedder, err := r.embedders.For(model)
		if err != nil {
			return err
		}
		// Connection released while embedding; per-statement updates after.
		vectors, err := embedder.Embed(ctx, llmruntime.EmbedRequest{ModelID: model, Dims: dims, Inputs: contents})
		if err != nil {
			return err
		}
		if len(vectors) != len(ids) {
			return fmt.Errorf("embedder returned %d vectors for %d chunks", len(vectors), len(ids))
		}
		for i, chunkID := range ids {
			if _, err := r.pool.Exec(ctx, `
				UPDATE kb_chunks SET embedding = $2::halfvec, embedding_model = $3 WHERE id = $1
			`, chunkID, EncodeVector(vectors[i]), model); err != nil {
				return err
			}
		}
	}
}

// EncodeVector renders a pgvector literal, zero-padded to ChunkDims (padding
// preserves cosine distance).
func EncodeVector(vector []float32) string {
	var builder strings.Builder
	builder.WriteByte('[')
	for i := 0; i < ChunkDims; i++ {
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

const maxDocumentBytes = 10 << 20 // 10 MiB

// fetchTextDocument pulls a url-sourced document. Same guardrails as the OCR
// fetcher: http(s) only, size cap, identified User-Agent.
func fetchTextDocument(ctx context.Context, sourceURI string) (string, error) {
	if !strings.HasPrefix(sourceURI, "http://") && !strings.HasPrefix(sourceURI, "https://") {
		return "", fmt.Errorf("source uri must be http(s), got %q", sourceURI)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURI, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "chatbots-platform-kb/1.0")
	resp, err := safehttp.ExternalClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("document fetch returned %d", resp.StatusCode)
	}
	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxDocumentBytes+1))
	if err != nil {
		return "", err
	}
	if len(payload) > maxDocumentBytes {
		return "", fmt.Errorf("document exceeds %d bytes", maxDocumentBytes)
	}
	return string(payload), nil
}
