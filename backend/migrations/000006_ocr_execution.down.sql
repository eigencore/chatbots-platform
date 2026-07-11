DROP TABLE IF EXISTS model_prices;

ALTER TABLE ocr_runs DROP COLUMN IF EXISTS attempts_json;
ALTER TABLE ocr_runs DROP COLUMN IF EXISTS cost_usd;
ALTER TABLE ocr_runs DROP COLUMN IF EXISTS output_tokens;
ALTER TABLE ocr_runs DROP COLUMN IF EXISTS input_tokens;
ALTER TABLE ocr_runs DROP COLUMN IF EXISTS model_id;
UPDATE ocr_runs SET status = 'failed' WHERE status = 'dead_lettered';
ALTER TABLE ocr_runs DROP CONSTRAINT ocr_runs_status_check;
ALTER TABLE ocr_runs ADD CONSTRAINT ocr_runs_status_check
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'needs_review'));

DROP TABLE IF EXISTS ocr_binding_trigger_classes;
DROP TABLE IF EXISTS ocr_taxonomy_classes;
