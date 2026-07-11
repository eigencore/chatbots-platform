-- Classifier taxonomy (ocr-redesign.md §2.2): a first-class per-workspace
-- table with platform defaults. Binding trigger classes reference it through
-- a join table, so a trigger list that does not match what the classifier can
-- emit is structurally impossible (v1's silent-mismatch bug).
CREATE TABLE IF NOT EXISTS ocr_taxonomy_classes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NULL REFERENCES workspaces(id),
    visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('platform', 'workspace')),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ocr_taxonomy_scope_consistency
        CHECK ((visibility = 'workspace' AND workspace_id IS NOT NULL) OR (visibility = 'platform' AND workspace_id IS NULL)),
    UNIQUE (workspace_id, slug)
);
CREATE UNIQUE INDEX idx_ocr_taxonomy_platform_slug ON ocr_taxonomy_classes (slug) WHERE visibility = 'platform';

INSERT INTO ocr_taxonomy_classes (id, workspace_id, visibility, slug, name, description) VALUES
    ('ocrclass_payment_receipt', NULL, 'platform', 'payment_receipt', 'Payment receipt', 'Proof of a payment: transfer voucher, wire receipt, POS slip.'),
    ('ocrclass_id_document',     NULL, 'platform', 'id_document',     'Identity document', 'Government-issued ID card, passport, or driver license.'),
    ('ocrclass_invoice',         NULL, 'platform', 'invoice',         'Invoice', 'Commercial invoice or bill.'),
    ('ocrclass_other',           NULL, 'platform', 'other',           'Other', 'Any document that matches no other class.')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ocr_binding_trigger_classes (
    binding_id TEXT NOT NULL REFERENCES ocr_bindings(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL REFERENCES ocr_taxonomy_classes(id) ON DELETE CASCADE,
    PRIMARY KEY (binding_id, class_id)
);

-- Run execution metrics (ocr-redesign.md §2.4) and the dead-letter status.
ALTER TABLE ocr_runs DROP CONSTRAINT ocr_runs_status_check;
ALTER TABLE ocr_runs ADD CONSTRAINT ocr_runs_status_check
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'needs_review', 'dead_lettered'));
ALTER TABLE ocr_runs ADD COLUMN model_id TEXT NULL;
ALTER TABLE ocr_runs ADD COLUMN input_tokens INTEGER NULL CHECK (input_tokens IS NULL OR input_tokens >= 0);
ALTER TABLE ocr_runs ADD COLUMN output_tokens INTEGER NULL CHECK (output_tokens IS NULL OR output_tokens >= 0);
ALTER TABLE ocr_runs ADD COLUMN cost_usd NUMERIC(12, 6) NULL;
-- Latency and outcome per provider attempt, in order.
ALTER TABLE ocr_runs ADD COLUMN attempts_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Model prices are overridable rows, never constants (v1-lessons rule #3):
-- platform defaults with optional per-workspace overrides. USD per 1M tokens.
CREATE TABLE IF NOT EXISTS model_prices (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NULL REFERENCES workspaces(id),
    visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('platform', 'workspace')),
    model_id TEXT NOT NULL,
    input_usd_per_mtok NUMERIC(12, 6) NOT NULL CHECK (input_usd_per_mtok >= 0),
    output_usd_per_mtok NUMERIC(12, 6) NOT NULL CHECK (output_usd_per_mtok >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT model_prices_scope_consistency
        CHECK ((visibility = 'workspace' AND workspace_id IS NOT NULL) OR (visibility = 'platform' AND workspace_id IS NULL)),
    UNIQUE (workspace_id, model_id)
);
CREATE UNIQUE INDEX idx_model_prices_platform_model ON model_prices (model_id) WHERE visibility = 'platform';

-- Verified against Anthropic pricing (2026-06). Prices for other providers are
-- added as rows (platform or per-workspace), never as code constants; a run
-- whose model has no price row records cost_usd = NULL instead of a guess.
INSERT INTO model_prices (id, workspace_id, visibility, model_id, input_usd_per_mtok, output_usd_per_mtok) VALUES
    ('price_claude_opus_4_8',   NULL, 'platform', 'anthropic/claude-opus-4-8',   5.000000, 25.000000),
    ('price_claude_sonnet_5',   NULL, 'platform', 'anthropic/claude-sonnet-5',   3.000000, 15.000000),
    ('price_claude_sonnet_4_5', NULL, 'platform', 'anthropic/claude-sonnet-4-5', 3.000000, 15.000000),
    ('price_claude_haiku_4_5',  NULL, 'platform', 'anthropic/claude-haiku-4-5',  1.000000,  5.000000)
ON CONFLICT DO NOTHING;
