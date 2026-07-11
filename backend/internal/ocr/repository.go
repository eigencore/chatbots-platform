package ocr

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

func (r Repository) ListExtractors(ctx context.Context, workspaceID string) ([]Extractor, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT e.id, e.workspace_id, e.slug, e.name, e.description, e.status, e.owner, e.tags, e.failure_reason,
			v.id, v.version, v.provider, v.provider_config_json, v.input_types, v.output_schema_json,
			v.prompt_template, v.normalization_json, v.confidence_policy_json, v.fallback_policy_json,
			e.created_at, e.updated_at
		FROM ocr_extractors e
		JOIN LATERAL (
			SELECT * FROM ocr_extractor_versions ev
			WHERE ev.extractor_id = e.id
			ORDER BY ev.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE e.workspace_id = $1 AND e.status <> 'archived'
		ORDER BY e.updated_at DESC, e.name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	extractors := make([]Extractor, 0)
	for rows.Next() {
		var extractor Extractor
		if err := scanExtractor(rows, &extractor); err != nil {
			return nil, err
		}
		extractors = append(extractors, extractor)
	}

	return extractors, rows.Err()
}

func (r Repository) GetExtractor(ctx context.Context, workspaceID string, extractorID string) (Extractor, error) {
	var extractor Extractor
	err := r.pool.QueryRow(ctx, `
		SELECT e.id, e.workspace_id, e.slug, e.name, e.description, e.status, e.owner, e.tags, e.failure_reason,
			v.id, v.version, v.provider, v.provider_config_json, v.input_types, v.output_schema_json,
			v.prompt_template, v.normalization_json, v.confidence_policy_json, v.fallback_policy_json,
			e.created_at, e.updated_at
		FROM ocr_extractors e
		JOIN LATERAL (
			SELECT * FROM ocr_extractor_versions ev
			WHERE ev.extractor_id = e.id
			ORDER BY ev.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE e.workspace_id = $1 AND e.id = $2 AND e.status <> 'archived'
	`, workspaceID, extractorID).Scan(
		&extractor.ID, &extractor.WorkspaceID, &extractor.Slug, &extractor.Name, &extractor.Description, &extractor.Status,
		&extractor.Owner, &extractor.Tags, &extractor.FailureReason, &extractor.LatestVersion.ID, &extractor.LatestVersion.Version,
		&extractor.LatestVersion.Provider, &extractor.LatestVersion.ProviderConfigJSON, &extractor.LatestVersion.InputTypes,
		&extractor.LatestVersion.OutputSchemaJSON, &extractor.LatestVersion.PromptTemplate, &extractor.LatestVersion.NormalizationJSON,
		&extractor.LatestVersion.ConfidencePolicyJSON, &extractor.LatestVersion.FallbackPolicyJSON, &extractor.CreatedAt, &extractor.UpdatedAt,
	)
	if err != nil {
		return Extractor{}, err
	}
	return extractor, nil
}

func (r Repository) CreateExtractor(ctx context.Context, workspaceID string, req CreateExtractorRequest) (Extractor, error) {
	extractorID, err := id.New("ocr")
	if err != nil {
		return Extractor{}, err
	}
	versionID, err := id.New("ocrver")
	if err != nil {
		return Extractor{}, err
	}

	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Extractor{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		INSERT INTO ocr_extractors (id, workspace_id, slug, name, description, status, owner, tags, failure_reason)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, extractorID, workspaceID, req.Slug, req.Name, req.Description, req.Status, req.Owner, req.Tags, req.FailureReason)
	if err != nil {
		return Extractor{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO ocr_extractor_versions (
			id, extractor_id, version, provider, provider_config_json, input_types,
			output_schema_json, prompt_template, normalization_json, confidence_policy_json,
			fallback_policy_json, published_at
		)
		VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
	`, versionID, extractorID, req.Version.Provider, req.Version.ProviderConfigJSON, req.Version.InputTypes, req.Version.OutputSchemaJSON, req.Version.PromptTemplate, req.Version.NormalizationJSON, req.Version.ConfidencePolicyJSON, req.Version.FallbackPolicyJSON)
	if err != nil {
		return Extractor{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Extractor{}, err
	}

	extractor, err := r.GetExtractor(ctx, workspaceID, extractorID)
	if err != nil {
		return Extractor{}, fmt.Errorf("created OCR extractor was not found: %w", err)
	}
	return extractor, nil
}

type extractorScanner interface {
	Scan(dest ...any) error
}

func scanExtractor(row extractorScanner, extractor *Extractor) error {
	return row.Scan(
		&extractor.ID, &extractor.WorkspaceID, &extractor.Slug, &extractor.Name, &extractor.Description, &extractor.Status,
		&extractor.Owner, &extractor.Tags, &extractor.FailureReason, &extractor.LatestVersion.ID, &extractor.LatestVersion.Version,
		&extractor.LatestVersion.Provider, &extractor.LatestVersion.ProviderConfigJSON, &extractor.LatestVersion.InputTypes,
		&extractor.LatestVersion.OutputSchemaJSON, &extractor.LatestVersion.PromptTemplate, &extractor.LatestVersion.NormalizationJSON,
		&extractor.LatestVersion.ConfidencePolicyJSON, &extractor.LatestVersion.FallbackPolicyJSON, &extractor.CreatedAt, &extractor.UpdatedAt,
	)
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func (r Repository) ListBindings(ctx context.Context, workspaceID string) ([]Binding, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT b.id, b.workspace_id, b.extractor_version_id, b.name, b.consumer_type, b.consumer_id, b.consumer_name,
			b.trigger, b.enabled, b.min_confidence, b.low_confidence_action,
			COALESCE(ARRAY(SELECT tc.class_id FROM ocr_binding_trigger_classes tc WHERE tc.binding_id = b.id ORDER BY tc.class_id), '{}'),
			b.created_at, b.updated_at
		FROM ocr_bindings b
		WHERE b.workspace_id = $1
		ORDER BY b.updated_at DESC, b.name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	bindings := make([]Binding, 0)
	for rows.Next() {
		var binding Binding
		if err := rows.Scan(&binding.ID, &binding.WorkspaceID, &binding.ExtractorVersionID, &binding.Name, &binding.ConsumerType, &binding.ConsumerID, &binding.ConsumerName, &binding.Trigger, &binding.Enabled, &binding.MinConfidence, &binding.LowConfidenceAction, &binding.TriggerClassIDs, &binding.CreatedAt, &binding.UpdatedAt); err != nil {
			return nil, err
		}
		bindings = append(bindings, binding)
	}

	return bindings, rows.Err()
}

func (r Repository) CreateBinding(ctx context.Context, workspaceID string, req CreateBindingRequest) (Binding, error) {
	bindingID, err := id.New("ocrbind")
	if err != nil {
		return Binding{}, err
	}
	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Binding{}, err
	}
	defer tx.Rollback(ctx)

	var binding Binding
	err = tx.QueryRow(ctx, `
		INSERT INTO ocr_bindings (
			id, workspace_id, extractor_version_id, name, consumer_type, consumer_id,
			consumer_name, trigger, enabled, min_confidence, low_confidence_action, config_json
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		RETURNING id, workspace_id, extractor_version_id, name, consumer_type, consumer_id, consumer_name,
			trigger, enabled, min_confidence, low_confidence_action, created_at, updated_at
	`, bindingID, workspaceID, req.ExtractorVersionID, req.Name, req.ConsumerType, req.ConsumerID, req.ConsumerName, req.Trigger, *req.Enabled, req.MinConfidence, req.LowConfidenceAction, req.ConfigJSON).
		Scan(&binding.ID, &binding.WorkspaceID, &binding.ExtractorVersionID, &binding.Name, &binding.ConsumerType, &binding.ConsumerID, &binding.ConsumerName, &binding.Trigger, &binding.Enabled, &binding.MinConfidence, &binding.LowConfidenceAction, &binding.CreatedAt, &binding.UpdatedAt)
	if err != nil {
		return Binding{}, err
	}

	// Trigger classes reference the taxonomy table by FK, so a class the
	// classifier cannot emit is rejected here (v1's silent-mismatch bug).
	for _, classID := range req.TriggerClassIDs {
		if _, err := tx.Exec(ctx, `INSERT INTO ocr_binding_trigger_classes (binding_id, class_id) VALUES ($1, $2)`, bindingID, classID); err != nil {
			return Binding{}, fmt.Errorf("trigger class %q: %w", classID, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return Binding{}, err
	}
	binding.TriggerClassIDs = req.TriggerClassIDs
	return binding, nil
}

func (r Repository) ListTaxonomyClasses(ctx context.Context, workspaceID string) ([]TaxonomyClass, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, workspace_id, visibility, slug, name, description, created_at, updated_at
		FROM ocr_taxonomy_classes
		WHERE workspace_id = $1 OR visibility = 'platform'
		ORDER BY visibility DESC, slug ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	classes := make([]TaxonomyClass, 0)
	for rows.Next() {
		var class TaxonomyClass
		if err := rows.Scan(&class.ID, &class.WorkspaceID, &class.Visibility, &class.Slug, &class.Name, &class.Description, &class.CreatedAt, &class.UpdatedAt); err != nil {
			return nil, err
		}
		classes = append(classes, class)
	}
	return classes, rows.Err()
}

func (r Repository) ListRuns(ctx context.Context, workspaceID string) ([]Run, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, workspace_id, extractor_version_id, binding_id, source_type, source_uri, status,
			provider, model_id, confidence, latency_ms, input_tokens, output_tokens, cost_usd,
			attempts_json, output_json, error_message, created_at, completed_at
		FROM ocr_runs
		WHERE workspace_id = $1
		ORDER BY created_at DESC
		LIMIT 100
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	runs := make([]Run, 0)
	for rows.Next() {
		var run Run
		if err := rows.Scan(&run.ID, &run.WorkspaceID, &run.ExtractorVersionID, &run.BindingID, &run.SourceType, &run.SourceURI, &run.Status, &run.Provider, &run.ModelID, &run.Confidence, &run.LatencyMs, &run.InputTokens, &run.OutputTokens, &run.CostUSD, &run.AttemptsJSON, &run.OutputJSON, &run.ErrorMessage, &run.CreatedAt, &run.CompletedAt); err != nil {
			return nil, err
		}
		runs = append(runs, run)
	}

	return runs, rows.Err()
}

func (r Repository) CreateRun(ctx context.Context, workspaceID string, req CreateRunRequest) (Run, error) {
	runID, err := id.New("ocrrun")
	if err != nil {
		return Run{}, err
	}
	req.applyDefaults()

	var run Run
	err = r.pool.QueryRow(ctx, `
		INSERT INTO ocr_runs (id, workspace_id, extractor_version_id, binding_id, source_type, source_uri, status, provider, output_json)
		VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7, $8)
		RETURNING id, workspace_id, extractor_version_id, binding_id, source_type, source_uri, status,
			provider, model_id, confidence, latency_ms, input_tokens, output_tokens, cost_usd,
			attempts_json, output_json, error_message, created_at, completed_at
	`, runID, workspaceID, req.ExtractorVersionID, req.BindingID, req.SourceType, req.SourceURI, req.Provider, req.OutputJSON).
		Scan(&run.ID, &run.WorkspaceID, &run.ExtractorVersionID, &run.BindingID, &run.SourceType, &run.SourceURI, &run.Status, &run.Provider, &run.ModelID, &run.Confidence, &run.LatencyMs, &run.InputTokens, &run.OutputTokens, &run.CostUSD, &run.AttemptsJSON, &run.OutputJSON, &run.ErrorMessage, &run.CreatedAt, &run.CompletedAt)
	if err != nil {
		return Run{}, err
	}

	return run, nil
}

// MarkRunFailed records that a run could not be scheduled or processed.
func (r Repository) MarkRunFailed(ctx context.Context, runID string, message string) error {
	_, err := r.pool.Exec(ctx, `UPDATE ocr_runs SET status='failed', error_message=$2, completed_at=NOW() WHERE id=$1`, runID, message)
	return err
}

func (r *CreateExtractorRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Tags == nil {
		r.Tags = []string{} // nil inserts SQL NULL, violating tags NOT NULL
	}
	if r.Version.Provider == "" {
		r.Version.Provider = "llm_vision"
	}
	if len(r.Version.InputTypes) == 0 {
		r.Version.InputTypes = []string{"pdf", "jpg", "png"}
	}
	r.Version.ProviderConfigJSON = defaultJSON(r.Version.ProviderConfigJSON)
	r.Version.OutputSchemaJSON = defaultJSON(r.Version.OutputSchemaJSON)
	r.Version.NormalizationJSON = defaultJSON(r.Version.NormalizationJSON)
	r.Version.ConfidencePolicyJSON = defaultJSON(r.Version.ConfidencePolicyJSON)
	r.Version.FallbackPolicyJSON = defaultJSON(r.Version.FallbackPolicyJSON)
}

func (r *CreateBindingRequest) applyDefaults() {
	if r.Enabled == nil {
		enabled := true
		r.Enabled = &enabled
	}
	if r.Trigger == "" {
		r.Trigger = "manual_run"
	}
	if r.MinConfidence == 0 {
		r.MinConfidence = 0.85
	}
	if r.LowConfidenceAction == "" {
		r.LowConfidenceAction = "fallback_provider"
	}
	if r.TriggerClassIDs == nil {
		r.TriggerClassIDs = []string{}
	}
	r.ConfigJSON = defaultJSON(r.ConfigJSON)
}

func (r *CreateRunRequest) applyDefaults() {
	if r.SourceType == "" {
		r.SourceType = "url"
	}
	if r.Provider == "" {
		r.Provider = "llm_vision"
	}
	r.OutputJSON = defaultJSON(r.OutputJSON)
}

func defaultJSON(value []byte) []byte {
	if !json.Valid(value) || len(value) == 0 {
		return []byte(`{}`)
	}
	return value
}
