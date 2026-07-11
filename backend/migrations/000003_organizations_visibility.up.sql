CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
    settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO organizations (id, slug, name)
VALUES ('default', 'default', 'Default Organization')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE workspaces ADD COLUMN organization_id TEXT REFERENCES organizations(id);
UPDATE workspaces SET organization_id = 'default' WHERE organization_id IS NULL;
ALTER TABLE workspaces ALTER COLUMN organization_id SET NOT NULL;

-- Business timezone is a workspace attribute, never a platform constant
-- (v1-lessons rule #3). UTC is the neutral default a fresh tenant overrides.
ALTER TABLE workspaces ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC';
ALTER TABLE workspaces ADD COLUMN settings_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE workspaces ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX idx_workspaces_organization ON workspaces (organization_id);

-- Platform-scoped catalog rows (native tools, platform extractor defaults) have
-- visibility='platform' and no workspace; tenant rows keep workspace scoping.
ALTER TABLE tools ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('platform', 'workspace'));
ALTER TABLE tools ALTER COLUMN workspace_id DROP NOT NULL;
ALTER TABLE tools ADD CONSTRAINT tools_scope_consistency
    CHECK ((visibility = 'workspace' AND workspace_id IS NOT NULL) OR (visibility = 'platform' AND workspace_id IS NULL));
CREATE UNIQUE INDEX idx_tools_platform_slug ON tools (slug) WHERE visibility = 'platform';

ALTER TABLE ocr_extractors ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('platform', 'workspace'));
ALTER TABLE ocr_extractors ALTER COLUMN workspace_id DROP NOT NULL;
ALTER TABLE ocr_extractors ADD CONSTRAINT ocr_extractors_scope_consistency
    CHECK ((visibility = 'workspace' AND workspace_id IS NOT NULL) OR (visibility = 'platform' AND workspace_id IS NULL));
CREATE UNIQUE INDEX idx_ocr_extractors_platform_slug ON ocr_extractors (slug) WHERE visibility = 'platform';
