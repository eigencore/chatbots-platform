package knowledgebases

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

const (
	defaultTopK     = 8
	maxTopK         = 50
	defaultEfSearch = 40
	rrfK            = 60 // Reciprocal Rank Fusion constant (industry default)
)

func (r *SearchRequest) applyDefaults() error {
	if r.TopK <= 0 {
		r.TopK = defaultTopK
	}
	if r.TopK > maxTopK {
		r.TopK = maxTopK
	}
	if r.EfSearch <= 0 {
		r.EfSearch = defaultEfSearch
	}
	if r.Mode == "" {
		r.Mode = "hybrid"
	}
	switch r.Mode {
	case "hybrid", "semantic", "keyword":
		return nil
	default:
		return errors.New("mode must be hybrid, semantic or keyword")
	}
}

// Search runs the requested legs inside one transaction so SET LOCAL scopes
// the HNSW knobs to these queries only. queryVector is the pgvector literal
// of the (already computed) query embedding — the provider call happened
// BEFORE this function acquired any connection; empty for keyword mode.
func (r Repository) Search(ctx context.Context, kb KnowledgeBase, req SearchRequest, queryVector string) ([]SearchResult, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if req.Mode != "keyword" {
		// pgvector >= 0.8: per-query recall knob + iterative scans, so the
		// tenant filter cannot starve the K nearest (rag-design.md §5).
		if _, err := tx.Exec(ctx, `SELECT set_config('hnsw.ef_search', $1, true)`, fmt.Sprint(req.EfSearch)); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true)`); err != nil {
			return nil, err
		}
	}

	var rows pgx.Rows
	switch req.Mode {
	case "semantic":
		rows, err = tx.Query(ctx, `
			WITH semantic AS (
				SELECT id, 1 - (embedding <=> $3::halfvec) AS similarity,
					ROW_NUMBER() OVER (ORDER BY embedding <=> $3::halfvec) AS rank
				FROM kb_chunks
				WHERE kb_id = $1 AND workspace_id = $2 AND embedding IS NOT NULL
				ORDER BY embedding <=> $3::halfvec
				LIMIT $4
			)
			SELECT c.id, c.document_id, d.title, c.content, c.chunk_index,
				s.similarity AS score, s.rank::int, NULL::int, c.metadata_json
			FROM semantic s
			JOIN kb_chunks c ON c.id = s.id
			JOIN kb_documents d ON d.id = c.document_id
			ORDER BY s.rank
		`, kb.ID, kb.WorkspaceID, queryVector, req.TopK)
	case "keyword":
		rows, err = tx.Query(ctx, `
			WITH keyword AS (
				SELECT id, ts_rank_cd(tsv, query) AS rank_score,
					ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, query) DESC) AS rank
				FROM kb_chunks, websearch_to_tsquery($3::regconfig, $4) query
				WHERE kb_id = $1 AND workspace_id = $2 AND tsv @@ query
				ORDER BY ts_rank_cd(tsv, query) DESC
				LIMIT $5
			)
			SELECT c.id, c.document_id, d.title, c.content, c.chunk_index,
				k.rank_score AS score, NULL::int, k.rank::int, c.metadata_json
			FROM keyword k
			JOIN kb_chunks c ON c.id = k.id
			JOIN kb_documents d ON d.id = c.document_id
			ORDER BY k.rank
		`, kb.ID, kb.WorkspaceID, kb.FTSLanguage, req.Query, req.TopK)
	default: // hybrid: RRF fusion in SQL (rag-design.md §5), k=60
		rows, err = tx.Query(ctx, `
			WITH semantic AS (
				SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $3::halfvec) AS rank
				FROM kb_chunks
				WHERE kb_id = $1 AND workspace_id = $2 AND embedding IS NOT NULL
				ORDER BY embedding <=> $3::halfvec
				LIMIT $6 * 2
			), keyword AS (
				SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, query) DESC) AS rank
				FROM kb_chunks, websearch_to_tsquery($4::regconfig, $5) query
				WHERE kb_id = $1 AND workspace_id = $2 AND tsv @@ query
				ORDER BY ts_rank_cd(tsv, query) DESC
				LIMIT $6 * 2
			), fused AS (
				SELECT COALESCE(s.id, k.id) AS id,
					COALESCE(1.0 / ($7 + s.rank), 0) + COALESCE(1.0 / ($7 + k.rank), 0) AS score,
					s.rank AS semantic_rank, k.rank AS keyword_rank
				FROM semantic s
				FULL OUTER JOIN keyword k USING (id)
			)
			SELECT c.id, c.document_id, d.title, c.content, c.chunk_index,
				f.score::float8, f.semantic_rank::int, f.keyword_rank::int, c.metadata_json
			FROM fused f
			JOIN kb_chunks c ON c.id = f.id
			JOIN kb_documents d ON d.id = c.document_id
			ORDER BY f.score DESC, c.id
			LIMIT $6
		`, kb.ID, kb.WorkspaceID, queryVector, kb.FTSLanguage, req.Query, req.TopK, rrfK)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := make([]SearchResult, 0, req.TopK)
	for rows.Next() {
		var result SearchResult
		if err := rows.Scan(&result.ChunkID, &result.DocumentID, &result.DocumentName, &result.Content,
			&result.ChunkIndex, &result.Score, &result.SemanticRank, &result.KeywordRank,
			&result.MetadataJSON); err != nil {
			return nil, err
		}
		results = append(results, result)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return results, tx.Commit(ctx)
}
