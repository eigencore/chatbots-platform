CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT 'api' CHECK (provider IN ('intercom', 'whatsapp', 'webchat', 'slack', 'api')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'connected', 'degraded', 'disabled')),
    agent_id TEXT NOT NULL DEFAULT '',
    inbox TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    secret_ref TEXT NULL,
    last_event_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, slug)
);

CREATE INDEX idx_channels_workspace_status ON channels (workspace_id, status);
