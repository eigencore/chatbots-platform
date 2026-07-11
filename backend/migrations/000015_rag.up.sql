-- RAG per docs/rag-design.md: pgvector halfvec + HNSW, FTS, per-KB embedding
-- and chunking config. Requires the pgvector/pgvector:pg18 image (>= 0.8 for
-- iterative index scans).

CREATE EXTENSION IF NOT EXISTS vector;

-- Per-KB embedding/chunking config (v1-lessons #7: never platform constants).
-- Dims cap 1536 = the halfvec column below; providers are asked for 1536-dim
-- vectors via their dimensions/MRL parameter (see DECISIONS-PENDING).
ALTER TABLE knowledge_bases ADD COLUMN embedding_provider TEXT NOT NULL DEFAULT 'openai';
ALTER TABLE knowledge_bases ADD COLUMN embedding_dims INTEGER NOT NULL DEFAULT 1536
    CHECK (embedding_dims > 0 AND embedding_dims <= 1536);
ALTER TABLE knowledge_bases ADD COLUMN chunk_size INTEGER NOT NULL DEFAULT 500 CHECK (chunk_size > 0);
ALTER TABLE knowledge_bases ADD COLUMN chunk_overlap INTEGER NOT NULL DEFAULT 50 CHECK (chunk_overlap >= 0);
ALTER TABLE knowledge_bases ADD COLUMN fts_language TEXT NOT NULL DEFAULT 'simple';
ALTER TABLE knowledge_bases ALTER COLUMN embedding_model SET DEFAULT 'openai/text-embedding-3-small';
UPDATE knowledge_bases SET embedding_model = 'openai/text-embedding-3-small' WHERE embedding_model = '';

-- kb_documents grows the ingestion lifecycle from the design doc. Existing
-- 'indexed' rows map to 'ready'.
ALTER TABLE kb_documents ADD COLUMN workspace_id TEXT NULL;
UPDATE kb_documents d SET workspace_id = kb.workspace_id
    FROM knowledge_bases kb WHERE kb.id = d.knowledge_base_id;
ALTER TABLE kb_documents ALTER COLUMN workspace_id SET NOT NULL;

ALTER TABLE kb_documents ADD COLUMN source_type TEXT NOT NULL DEFAULT 'text'
    CHECK (source_type IN ('text', 'url', 'file'));
ALTER TABLE kb_documents ADD COLUMN error_message TEXT NULL;
ALTER TABLE kb_documents ADD COLUMN chunk_count INTEGER NOT NULL DEFAULT 0 CHECK (chunk_count >= 0);

ALTER TABLE kb_documents DROP CONSTRAINT kb_documents_status_check;
UPDATE kb_documents SET status = 'ready' WHERE status = 'indexed';
ALTER TABLE kb_documents ADD CONSTRAINT kb_documents_status_check
    CHECK (status IN ('pending', 'processing', 'ready', 'failed', 'dead_lettered'));

-- Idempotency key (sha256 of content). Legacy duplicates are made unique by
-- suffixing the row id so the unique index always builds.
ALTER TABLE kb_documents ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
UPDATE kb_documents SET content_hash = encode(sha256(convert_to(content, 'UTF8')), 'hex');
UPDATE kb_documents SET content_hash = content_hash || '-' || id
    WHERE id IN (
        SELECT id FROM (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY knowledge_base_id, content_hash ORDER BY created_at) AS rn
            FROM kb_documents
        ) ranked WHERE rn > 1
    );
CREATE UNIQUE INDEX idx_kb_documents_content_hash ON kb_documents (knowledge_base_id, content_hash);

CREATE TABLE IF NOT EXISTS kb_chunks (
    id              TEXT PRIMARY KEY,
    workspace_id    TEXT NOT NULL,
    kb_id           TEXT NOT NULL,
    document_id     TEXT NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
    chunk_index     INTEGER NOT NULL,
    content         TEXT NOT NULL,
    token_count     INTEGER NOT NULL DEFAULT 0,
    embedding       halfvec(1536) NULL,        -- NULL until embedded
    embedding_model TEXT NOT NULL,             -- detects config drift -> re-embed
    tsv             tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX kb_chunks_embedding_hnsw ON kb_chunks
    USING hnsw (embedding halfvec_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX kb_chunks_tsv_gin ON kb_chunks USING gin (tsv);
CREATE INDEX kb_chunks_kb ON kb_chunks (kb_id, workspace_id);
