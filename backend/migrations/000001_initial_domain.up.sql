CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO workspaces (id, name)
VALUES ('default', 'Default Workspace')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'archived')),
    icon TEXT NOT NULL DEFAULT 'robot',
    color TEXT NOT NULL DEFAULT '#4A70A9',
    owner TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, slug)
);

CREATE TABLE IF NOT EXISTS agent_versions (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    model_id TEXT NOT NULL,
    prompt_ref TEXT NOT NULL,
    prompt_version INTEGER NULL,
    temperature NUMERIC(3,2) NULL CHECK (temperature IS NULL OR (temperature >= 0 AND temperature <= 2)),
    max_steps INTEGER NOT NULL DEFAULT 10 CHECK (max_steps > 0),
    routing_mode TEXT NOT NULL DEFAULT 'tool_use' CHECK (routing_mode IN ('direct', 'tool_use', 'planner', 'router')),
    response_mode TEXT NOT NULL DEFAULT 'text' CHECK (response_mode IN ('text', 'json_schema', 'tool_result')),
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    UNIQUE (agent_id, version)
);

CREATE TABLE IF NOT EXISTS agent_capabilities (
    id TEXT PRIMARY KEY,
    agent_version_id TEXT NOT NULL REFERENCES agent_versions(id) ON DELETE CASCADE,
    capability_type TEXT NOT NULL CHECK (capability_type IN ('tool', 'skill', 'mcp_server', 'knowledge_base', 'ocr_extractor', 'subagent')),
    capability_id TEXT NOT NULL,
    capability_version_id TEXT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tools (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'enabled', 'disabled', 'archived')),
    owner TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, slug)
);

CREATE TABLE IF NOT EXISTS tool_versions (
    id TEXT PRIMARY KEY,
    tool_id TEXT NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    input_schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    invocation_type TEXT NOT NULL DEFAULT 'http' CHECK (invocation_type IN ('http', 'internal', 'mcp', 'cloud_task', 'pubsub', 'mock')),
    invocation_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    auth_mode TEXT NOT NULL DEFAULT 'none' CHECK (auth_mode IN ('none', 'api_key', 'oauth', 'service_account', 'secret_ref')),
    secret_ref TEXT NULL,
    timeout_ms INTEGER NOT NULL DEFAULT 8000 CHECK (timeout_ms > 0),
    retry_policy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    UNIQUE (tool_id, version)
);

CREATE TABLE IF NOT EXISTS tool_bindings (
    id TEXT PRIMARY KEY,
    tool_version_id TEXT NOT NULL REFERENCES tool_versions(id) ON DELETE CASCADE,
    consumer_type TEXT NOT NULL CHECK (consumer_type IN ('agent', 'skill', 'workflow')),
    consumer_id TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    policy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ocr_extractors (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'enabled', 'paused', 'failed', 'archived')),
    owner TEXT NOT NULL DEFAULT '',
    tags TEXT[] NOT NULL DEFAULT '{}',
    failure_reason TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, slug)
);

CREATE TABLE IF NOT EXISTS ocr_extractor_versions (
    id TEXT PRIMARY KEY,
    extractor_id TEXT NOT NULL REFERENCES ocr_extractors(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('google_document_ai', 'nutrient', 'tesseract', 'custom', 'llm_vision')),
    provider_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    input_types TEXT[] NOT NULL DEFAULT '{}',
    output_schema_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    prompt_template TEXT NOT NULL DEFAULT '',
    normalization_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    confidence_policy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    fallback_policy_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ NULL,
    UNIQUE (extractor_id, version)
);

CREATE TABLE IF NOT EXISTS ocr_bindings (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    extractor_version_id TEXT NOT NULL REFERENCES ocr_extractor_versions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    consumer_type TEXT NOT NULL CHECK (consumer_type IN ('tool', 'skill', 'agent', 'channel', 'kb_ingestion')),
    consumer_id TEXT NOT NULL,
    consumer_name TEXT NOT NULL DEFAULT '',
    trigger TEXT NOT NULL CHECK (trigger IN ('attachment_received', 'tool_call', 'manual_run', 'kb_document_ingested', 'channel_event')),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    min_confidence NUMERIC(4,3) NOT NULL DEFAULT 0.850 CHECK (min_confidence >= 0 AND min_confidence <= 1),
    low_confidence_action TEXT NOT NULL DEFAULT 'fallback_provider' CHECK (low_confidence_action IN ('fallback_provider', 'ask_human', 'skip', 'continue_with_warning')),
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ocr_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    extractor_version_id TEXT NOT NULL REFERENCES ocr_extractor_versions(id),
    binding_id TEXT NULL REFERENCES ocr_bindings(id),
    source_type TEXT NOT NULL CHECK (source_type IN ('upload', 'url', 'gcs_object', 'channel_attachment')),
    source_uri TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'needs_review')),
    provider TEXT NOT NULL,
    confidence NUMERIC(4,3) NULL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    latency_ms INTEGER NULL CHECK (latency_ms IS NULL OR latency_ms >= 0),
    output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_agents_workspace_status ON agents (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_tools_workspace_status ON tools (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_ocr_extractors_workspace_status ON ocr_extractors (workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_ocr_runs_workspace_created ON ocr_runs (workspace_id, created_at DESC);
