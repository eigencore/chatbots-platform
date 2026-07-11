-- MCP wrap-up: connection config on server rows + check bookkeeping.
-- stdio is intentionally NOT a supported transport (multi-tenant platform;
-- docs/DECISIONS-PENDING.md) — the API rejects it; existing rows keep their
-- value until edited.

ALTER TABLE mcp_servers ADD COLUMN headers_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE mcp_servers ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 10000 CHECK (timeout_ms > 0);
ALTER TABLE mcp_servers ADD COLUMN last_checked_at TIMESTAMPTZ NULL;
