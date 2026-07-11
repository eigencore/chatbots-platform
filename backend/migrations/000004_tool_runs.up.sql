-- Pure JS-expression tools (docs/tools-redesign.md §3) get a first-class
-- invocation type.
ALTER TABLE tool_versions DROP CONSTRAINT tool_versions_invocation_type_check;
ALTER TABLE tool_versions ADD CONSTRAINT tool_versions_invocation_type_check
    CHECK (invocation_type IN ('http', 'expression', 'internal', 'mcp', 'cloud_task', 'pubsub', 'mock'));

CREATE TABLE IF NOT EXISTS tool_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    tool_version_id TEXT NOT NULL REFERENCES tool_versions(id),
    binding_id TEXT NULL REFERENCES tool_bindings(id),
    consumer_type TEXT NULL,
    consumer_id TEXT NULL,
    conversation_id TEXT NULL,
    operation_id TEXT NULL,
    status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'timed_out', 'rejected')),
    args_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NULL,
    latency_ms INTEGER NULL CHECK (latency_ms IS NULL OR latency_ms >= 0),
    cost_usd NUMERIC(12, 6) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tool_runs_workspace_created ON tool_runs (workspace_id, created_at DESC);
CREATE INDEX idx_tool_runs_tool_version ON tool_runs (tool_version_id, created_at DESC);
-- Idempotency: re-delivered tasks carrying the same operation ID must not
-- double-execute (architecture.md §5).
CREATE UNIQUE INDEX idx_tool_runs_operation ON tool_runs (operation_id) WHERE operation_id IS NOT NULL;
