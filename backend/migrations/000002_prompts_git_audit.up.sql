CREATE TABLE IF NOT EXISTS prompts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    folder TEXT NOT NULL DEFAULT 'general',
    agent_ref TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived', 'deleted')),
    owner TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, slug)
);

CREATE TABLE IF NOT EXISTS prompt_versions (
    id TEXT PRIMARY KEY,
    prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    editor_mode TEXT NOT NULL DEFAULT 'markdown' CHECK (editor_mode IN ('markdown', 'xml', 'plain')),
    template TEXT NOT NULL,
    variables TEXT[] NOT NULL DEFAULT '{}',
    change_summary TEXT NOT NULL DEFAULT '',
    git_commit_sha TEXT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    UNIQUE (prompt_id, version)
);

CREATE TABLE IF NOT EXISTS prompt_audit_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    prompt_id TEXT NULL REFERENCES prompts(id) ON DELETE SET NULL,
    prompt_version_id TEXT NULL REFERENCES prompt_versions(id) ON DELETE SET NULL,
    actor_id TEXT NOT NULL DEFAULT '',
    actor_email TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'published', 'archived', 'deleted', 'restored')),
    diff_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    git_commit_sha TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompts_workspace_status ON prompts (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_prompts_workspace_folder ON prompts (workspace_id, folder);
CREATE INDEX IF NOT EXISTS idx_prompt_versions_prompt_version ON prompt_versions (prompt_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_prompt_audit_prompt_created ON prompt_audit_events (prompt_id, created_at DESC);
