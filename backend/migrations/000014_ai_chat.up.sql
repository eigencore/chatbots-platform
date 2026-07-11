-- AI chat: conversations + typed message parts, and llm_calls — the first
-- table of the in-house LLM tracing decided in architecture.md §7.

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    title TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_conversations_workspace ON conversations (workspace_id, updated_at DESC);

-- content_json is an array of typed parts:
--   {type:'text', text} | {type:'tool_use', id, name, input}
--   | {type:'tool_result', toolUseId, content, isError}
CREATE TABLE IF NOT EXISTS conversation_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
    content_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    model TEXT NULL,
    stop_reason TEXT NULL,
    input_tokens INTEGER NULL CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens INTEGER NULL CHECK (output_tokens IS NULL OR output_tokens >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_conversation_messages_conversation ON conversation_messages (conversation_id, created_at);

-- One row per provider call, written synchronously with the call
-- (architecture.md §8: FinOps from day one). cost_usd is NULL when no
-- model_prices row exists for the model — never guessed.
CREATE TABLE IF NOT EXISTS llm_calls (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    conversation_id TEXT NULL,
    agent_id TEXT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd NUMERIC(12, 6) NULL,
    error TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_llm_calls_workspace ON llm_calls (workspace_id, created_at DESC);
CREATE INDEX idx_llm_calls_conversation ON llm_calls (conversation_id) WHERE conversation_id IS NOT NULL;

-- Platform default prices for the refreshed model catalog. Verified against
-- the providers' official pricing pages on 2026-07-11. Google Pro-tier
-- prices are the <=200k-prompt tier (the table holds one price per model;
-- long-context surcharges are a known v0 simplification).
INSERT INTO model_prices (id, workspace_id, visibility, model_id, input_usd_per_mtok, output_usd_per_mtok) VALUES
    ('price_gpt_5_6_terra',        NULL, 'platform', 'openai/gpt-5.6-terra',          2.500000, 15.000000),
    ('price_gpt_5_6_luna',         NULL, 'platform', 'openai/gpt-5.6-luna',           1.000000,  6.000000),
    ('price_gemini_3_1_pro',       NULL, 'platform', 'google/gemini-3.1-pro-preview', 2.000000, 12.000000),
    ('price_gemini_3_5_flash',     NULL, 'platform', 'google/gemini-3.5-flash',       1.500000,  9.000000)
ON CONFLICT DO NOTHING;
