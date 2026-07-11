package agents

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

func (r Repository) List(ctx context.Context, workspaceID string) ([]Agent, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT a.id, a.workspace_id, a.slug, a.name, a.description, a.status, a.icon, a.color, a.owner,
			v.id, v.version, v.model_id, v.prompt_ref, v.prompt_version, v.temperature,
			v.max_steps, v.routing_mode, v.response_mode, v.config_json,
			a.created_at, a.updated_at
		FROM agents a
		JOIN LATERAL (
			SELECT * FROM agent_versions av
			WHERE av.agent_id = a.id
			ORDER BY av.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE a.workspace_id = $1 AND a.status <> 'archived'
		ORDER BY a.updated_at DESC, a.name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	agents := make([]Agent, 0)
	for rows.Next() {
		var agent Agent
		if err := scanAgent(rows, &agent); err != nil {
			return nil, err
		}
		agents = append(agents, agent)
	}

	return agents, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, agentID string) (Agent, error) {
	var agent Agent
	err := r.pool.QueryRow(ctx, `
		SELECT a.id, a.workspace_id, a.slug, a.name, a.description, a.status, a.icon, a.color, a.owner,
			v.id, v.version, v.model_id, v.prompt_ref, v.prompt_version, v.temperature,
			v.max_steps, v.routing_mode, v.response_mode, v.config_json,
			a.created_at, a.updated_at
		FROM agents a
		JOIN LATERAL (
			SELECT * FROM agent_versions av
			WHERE av.agent_id = a.id
			ORDER BY av.version DESC
			LIMIT 1
		) v ON TRUE
		WHERE a.workspace_id = $1 AND a.id = $2 AND a.status <> 'archived'
	`, workspaceID, agentID).Scan(
		&agent.ID, &agent.WorkspaceID, &agent.Slug, &agent.Name, &agent.Description, &agent.Status, &agent.Icon, &agent.Color, &agent.Owner,
		&agent.LatestVersion.ID, &agent.LatestVersion.Version, &agent.LatestVersion.ModelID, &agent.LatestVersion.PromptRef,
		&agent.LatestVersion.PromptVersion, &agent.LatestVersion.Temperature, &agent.LatestVersion.MaxSteps,
		&agent.LatestVersion.RoutingMode, &agent.LatestVersion.ResponseMode, &agent.LatestVersion.ConfigJSON,
		&agent.CreatedAt, &agent.UpdatedAt,
	)
	if err != nil {
		return Agent{}, err
	}
	return agent, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req CreateAgentRequest) (Agent, error) {
	agentID, err := id.New("agent")
	if err != nil {
		return Agent{}, err
	}
	versionID, err := id.New("agentver")
	if err != nil {
		return Agent{}, err
	}

	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Agent{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		INSERT INTO agents (id, workspace_id, slug, name, description, status, icon, color, owner)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`, agentID, workspaceID, req.Slug, req.Name, req.Description, req.Status, req.Icon, req.Color, req.Owner)
	if err != nil {
		return Agent{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO agent_versions (
			id, agent_id, version, model_id, prompt_ref, prompt_version, temperature,
			max_steps, routing_mode, response_mode, config_json, published_at
		)
		VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
	`, versionID, agentID, req.Version.ModelID, req.Version.PromptRef, req.Version.PromptVersion, req.Version.Temperature, req.Version.MaxSteps, req.Version.RoutingMode, req.Version.ResponseMode, req.Version.ConfigJSON)
	if err != nil {
		return Agent{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Agent{}, err
	}

	agent, err := r.Get(ctx, workspaceID, agentID)
	if err != nil {
		return Agent{}, fmt.Errorf("created agent was not found: %w", err)
	}
	return agent, nil
}

func (r Repository) Update(ctx context.Context, workspaceID string, agentID string, req CreateAgentRequest) (Agent, error) {
	if _, err := r.Get(ctx, workspaceID, agentID); err != nil {
		return Agent{}, err
	}
	versionID, err := id.New("agentver")
	if err != nil {
		return Agent{}, err
	}

	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Agent{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		UPDATE agents SET name=$1, description=$2, status=$3, icon=$4, color=$5, owner=$6, updated_at=NOW()
		WHERE workspace_id=$7 AND id=$8
	`, req.Name, req.Description, req.Status, req.Icon, req.Color, req.Owner, workspaceID, agentID)
	if err != nil {
		return Agent{}, err
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO agent_versions (
			id, agent_id, version, model_id, prompt_ref, prompt_version, temperature,
			max_steps, routing_mode, response_mode, config_json, published_at
		)
		SELECT $1, $2, COALESCE(MAX(version), 0) + 1, $3, $4, $5, $6, $7, $8, $9, $10, NOW()
		FROM agent_versions WHERE agent_id = $2
	`, versionID, agentID, req.Version.ModelID, req.Version.PromptRef, req.Version.PromptVersion, req.Version.Temperature, req.Version.MaxSteps, req.Version.RoutingMode, req.Version.ResponseMode, req.Version.ConfigJSON)
	if err != nil {
		return Agent{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Agent{}, err
	}

	agent, err := r.Get(ctx, workspaceID, agentID)
	if err != nil {
		return Agent{}, fmt.Errorf("updated agent was not found: %w", err)
	}
	return agent, nil
}

// Delete soft-deletes by archiving and reports the archived agent's name.
// Archived agents are excluded from reads, so archiving an already-archived
// id reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, agentID string) (string, error) {
	var name string
	err := r.pool.QueryRow(ctx, `
		UPDATE agents SET status='archived', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
		RETURNING name
	`, workspaceID, agentID).Scan(&name)
	if err != nil {
		return "", err
	}
	return name, nil
}

type agentScanner interface {
	Scan(dest ...any) error
}

func scanAgent(row agentScanner, agent *Agent) error {
	return row.Scan(
		&agent.ID, &agent.WorkspaceID, &agent.Slug, &agent.Name, &agent.Description, &agent.Status, &agent.Icon, &agent.Color, &agent.Owner,
		&agent.LatestVersion.ID, &agent.LatestVersion.Version, &agent.LatestVersion.ModelID, &agent.LatestVersion.PromptRef,
		&agent.LatestVersion.PromptVersion, &agent.LatestVersion.Temperature, &agent.LatestVersion.MaxSteps,
		&agent.LatestVersion.RoutingMode, &agent.LatestVersion.ResponseMode, &agent.LatestVersion.ConfigJSON,
		&agent.CreatedAt, &agent.UpdatedAt,
	)
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

func (r *CreateAgentRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Icon == "" {
		r.Icon = "robot"
	}
	if r.Color == "" {
		r.Color = "#4A70A9"
	}
	if r.Version.ModelID == "" {
		r.Version.ModelID = "anthropic/claude-sonnet-4-5"
	}
	if r.Version.PromptRef == "" {
		r.Version.PromptRef = r.Slug
	}
	if r.Version.MaxSteps == 0 {
		r.Version.MaxSteps = 10
	}
	if r.Version.RoutingMode == "" {
		r.Version.RoutingMode = "tool_use"
	}
	if r.Version.ResponseMode == "" {
		r.Version.ResponseMode = "text"
	}
	if !json.Valid(r.Version.ConfigJSON) || len(r.Version.ConfigJSON) == 0 {
		r.Version.ConfigJSON = []byte(`{}`)
	}
}
