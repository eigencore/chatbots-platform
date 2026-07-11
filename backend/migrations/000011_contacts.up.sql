CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    external_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    primary_channel TEXT NOT NULL DEFAULT 'api' CHECK (primary_channel IN ('intercom', 'whatsapp', 'webchat', 'slack', 'api')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'archived')),
    consent TEXT NOT NULL DEFAULT 'unknown' CHECK (consent IN ('granted', 'revoked', 'unknown')),
    owner TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    segments TEXT[] NOT NULL DEFAULT '{}',
    last_seen_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_contacts_workspace_status ON contacts (workspace_id, status);
CREATE UNIQUE INDEX idx_contacts_workspace_external ON contacts (workspace_id, external_id) WHERE external_id <> '';
