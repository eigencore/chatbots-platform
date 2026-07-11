package tools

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

func (r Repository) List(ctx context.Context, workspaceID string) ([]Tool, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT t.id, t.workspace_id, t.slug, t.name, t.description, t.status, t.owner, t.tags,
			v.id, v.version, v.input_schema_json, v.output_schema_json, v.invocation_type,
			v.invocation_config_json, v.auth_mode, v.secret_ref, v.timeout_ms, v.retry_policy_json,
			t.created_at, t.updated_at
		FROM tools t
		JOIN LATERAL (
			SELECT * FROM tool_versions tv
			WHERE tv.tool_id = t.id
			ORDER BY tv.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE t.workspace_id = $1 AND t.status <> 'archived'
		ORDER BY t.updated_at DESC, t.name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tools := make([]Tool, 0)
	for rows.Next() {
		var tool Tool
		if err := scanTool(rows, &tool); err != nil {
			return nil, err
		}
		tools = append(tools, tool)
	}

	return tools, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, toolID string) (Tool, error) {
	var tool Tool
	err := r.pool.QueryRow(ctx, `
		SELECT t.id, t.workspace_id, t.slug, t.name, t.description, t.status, t.owner, t.tags,
			v.id, v.version, v.input_schema_json, v.output_schema_json, v.invocation_type,
			v.invocation_config_json, v.auth_mode, v.secret_ref, v.timeout_ms, v.retry_policy_json,
			t.created_at, t.updated_at
		FROM tools t
		JOIN LATERAL (
			SELECT * FROM tool_versions tv
			WHERE tv.tool_id = t.id
			ORDER BY tv.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE t.workspace_id = $1 AND t.id = $2 AND t.status <> 'archived'
	`, workspaceID, toolID).Scan(
		&tool.ID, &tool.WorkspaceID, &tool.Slug, &tool.Name, &tool.Description, &tool.Status, &tool.Owner, &tool.Tags,
		&tool.LatestVersion.ID, &tool.LatestVersion.Version, &tool.LatestVersion.InputSchemaJSON,
		&tool.LatestVersion.OutputSchemaJSON, &tool.LatestVersion.InvocationType, &tool.LatestVersion.InvocationConfigJSON,
		&tool.LatestVersion.AuthMode, &tool.LatestVersion.SecretRef, &tool.LatestVersion.TimeoutMs,
		&tool.LatestVersion.RetryPolicyJSON, &tool.CreatedAt, &tool.UpdatedAt,
	)
	if err != nil {
		return Tool{}, err
	}
	return tool, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req CreateToolRequest) (Tool, error) {
	toolID, err := id.New("tool")
	if err != nil {
		return Tool{}, err
	}
	versionID, err := id.New("toolver")
	if err != nil {
		return Tool{}, err
	}

	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Tool{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		INSERT INTO tools (id, workspace_id, slug, name, description, status, owner, tags)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`, toolID, workspaceID, req.Slug, req.Name, req.Description, req.Status, req.Owner, req.Tags)
	if err != nil {
		return Tool{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO tool_versions (
			id, tool_id, version, input_schema_json, output_schema_json, invocation_type,
			invocation_config_json, auth_mode, secret_ref, timeout_ms, retry_policy_json, published_at
		)
		VALUES ($1, $2, 1, $3, $4, $5, $6, $7, NULLIF($8, ''), $9, $10, NOW())
	`, versionID, toolID, req.Version.InputSchemaJSON, req.Version.OutputSchemaJSON, req.Version.InvocationType, req.Version.InvocationConfigJSON, req.Version.AuthMode, req.Version.SecretRef, req.Version.TimeoutMs, req.Version.RetryPolicyJSON)
	if err != nil {
		return Tool{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Tool{}, err
	}

	tool, err := r.Get(ctx, workspaceID, toolID)
	if err != nil {
		return Tool{}, fmt.Errorf("created tool was not found: %w", err)
	}
	return tool, nil
}

func (r Repository) Update(ctx context.Context, workspaceID string, toolID string, req CreateToolRequest) (Tool, error) {
	if _, err := r.Get(ctx, workspaceID, toolID); err != nil {
		return Tool{}, err
	}
	versionID, err := id.New("toolver")
	if err != nil {
		return Tool{}, err
	}

	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Tool{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE tools SET name=$1, description=$2, status=$3, owner=$4, tags=$5, updated_at=NOW()
		WHERE workspace_id=$6 AND id=$7
	`, req.Name, req.Description, req.Status, req.Owner, req.Tags, workspaceID, toolID)
	if err != nil {
		return Tool{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO tool_versions (
			id, tool_id, version, input_schema_json, output_schema_json, invocation_type,
			invocation_config_json, auth_mode, secret_ref, timeout_ms, retry_policy_json, published_at
		)
		SELECT $1, $2, COALESCE(MAX(version), 0) + 1, $3, $4, $5, $6, $7, NULLIF($8, ''), $9, $10, NOW()
		FROM tool_versions WHERE tool_id = $2
	`, versionID, toolID, req.Version.InputSchemaJSON, req.Version.OutputSchemaJSON, req.Version.InvocationType, req.Version.InvocationConfigJSON, req.Version.AuthMode, req.Version.SecretRef, req.Version.TimeoutMs, req.Version.RetryPolicyJSON)
	if err != nil {
		return Tool{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Tool{}, err
	}

	tool, err := r.Get(ctx, workspaceID, toolID)
	if err != nil {
		return Tool{}, fmt.Errorf("updated tool was not found: %w", err)
	}
	return tool, nil
}

// Delete soft-deletes by archiving and reports the archived tool's name.
// Archived tools are excluded from reads, so archiving an already-archived id
// reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, toolID string) (string, error) {
	var name string
	err := r.pool.QueryRow(ctx, `
		UPDATE tools SET status='archived', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
		RETURNING name
	`, workspaceID, toolID).Scan(&name)
	if err != nil {
		return "", err
	}
	return name, nil
}

type toolScanner interface {
	Scan(dest ...any) error
}

func scanTool(row toolScanner, tool *Tool) error {
	return row.Scan(
		&tool.ID, &tool.WorkspaceID, &tool.Slug, &tool.Name, &tool.Description, &tool.Status, &tool.Owner, &tool.Tags,
		&tool.LatestVersion.ID, &tool.LatestVersion.Version, &tool.LatestVersion.InputSchemaJSON,
		&tool.LatestVersion.OutputSchemaJSON, &tool.LatestVersion.InvocationType, &tool.LatestVersion.InvocationConfigJSON,
		&tool.LatestVersion.AuthMode, &tool.LatestVersion.SecretRef, &tool.LatestVersion.TimeoutMs,
		&tool.LatestVersion.RetryPolicyJSON, &tool.CreatedAt, &tool.UpdatedAt,
	)
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func (r *CreateToolRequest) applyDefaults() {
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
	if !json.Valid(r.Version.InputSchemaJSON) || len(r.Version.InputSchemaJSON) == 0 {
		r.Version.InputSchemaJSON = []byte(`{}`)
	}
	if !json.Valid(r.Version.OutputSchemaJSON) || len(r.Version.OutputSchemaJSON) == 0 {
		r.Version.OutputSchemaJSON = []byte(`{}`)
	}
	if r.Version.InvocationType == "" {
		r.Version.InvocationType = "http"
	}
	if !json.Valid(r.Version.InvocationConfigJSON) || len(r.Version.InvocationConfigJSON) == 0 {
		r.Version.InvocationConfigJSON = []byte(`{}`)
	}
	if r.Version.AuthMode == "" {
		r.Version.AuthMode = "none"
	}
	if r.Version.TimeoutMs == 0 {
		r.Version.TimeoutMs = 8000
	}
	if !json.Valid(r.Version.RetryPolicyJSON) || len(r.Version.RetryPolicyJSON) == 0 {
		r.Version.RetryPolicyJSON = []byte(`{}`)
	}
}
