DROP INDEX IF EXISTS idx_ocr_extractors_platform_slug;
ALTER TABLE ocr_extractors DROP CONSTRAINT IF EXISTS ocr_extractors_scope_consistency;
DELETE FROM ocr_extractors WHERE workspace_id IS NULL;
ALTER TABLE ocr_extractors ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE ocr_extractors DROP COLUMN IF EXISTS visibility;

DROP INDEX IF EXISTS idx_tools_platform_slug;
ALTER TABLE tools DROP CONSTRAINT IF EXISTS tools_scope_consistency;
DELETE FROM tools WHERE workspace_id IS NULL;
ALTER TABLE tools ALTER COLUMN workspace_id SET NOT NULL;
ALTER TABLE tools DROP COLUMN IF EXISTS visibility;

DROP INDEX IF EXISTS idx_workspaces_organization;
ALTER TABLE workspaces DROP COLUMN IF EXISTS updated_at;
ALTER TABLE workspaces DROP COLUMN IF EXISTS settings_json;
ALTER TABLE workspaces DROP COLUMN IF EXISTS timezone;
ALTER TABLE workspaces DROP COLUMN IF EXISTS organization_id;

DROP TABLE IF EXISTS organizations;
