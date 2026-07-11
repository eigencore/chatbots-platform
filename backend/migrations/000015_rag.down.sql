DROP TABLE IF EXISTS kb_chunks;

DROP INDEX IF EXISTS idx_kb_documents_content_hash;
ALTER TABLE kb_documents DROP COLUMN content_hash;
ALTER TABLE kb_documents DROP CONSTRAINT kb_documents_status_check;
UPDATE kb_documents SET status = 'indexed' WHERE status IN ('ready');
UPDATE kb_documents SET status = 'failed' WHERE status IN ('processing', 'dead_lettered');
ALTER TABLE kb_documents ADD CONSTRAINT kb_documents_status_check
    CHECK (status IN ('pending', 'indexed', 'failed'));
ALTER TABLE kb_documents DROP COLUMN chunk_count;
ALTER TABLE kb_documents DROP COLUMN error_message;
ALTER TABLE kb_documents DROP COLUMN source_type;
ALTER TABLE kb_documents DROP COLUMN workspace_id;

ALTER TABLE knowledge_bases ALTER COLUMN embedding_model SET DEFAULT '';
ALTER TABLE knowledge_bases DROP COLUMN fts_language;
ALTER TABLE knowledge_bases DROP COLUMN chunk_overlap;
ALTER TABLE knowledge_bases DROP COLUMN chunk_size;
ALTER TABLE knowledge_bases DROP COLUMN embedding_dims;
ALTER TABLE knowledge_bases DROP COLUMN embedding_provider;
