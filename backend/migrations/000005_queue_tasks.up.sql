-- Local-dev queue backing (architecture.md §5). In production Cloud Tasks is
-- the queue; this table gives docker-compose the same semantics: bounded
-- claiming, retries with backoff, and dead-lettering instead of silent drops.
CREATE TABLE IF NOT EXISTS queue_tasks (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    workspace_id TEXT NULL REFERENCES workspaces(id),
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'dead_lettered')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_at TIMESTAMPTZ NULL,
    locked_by TEXT NULL,
    last_error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL
);

CREATE INDEX idx_queue_tasks_claim ON queue_tasks (kind, run_at) WHERE status = 'queued';
CREATE INDEX idx_queue_tasks_running ON queue_tasks (locked_at) WHERE status = 'running';
