package skills

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

const skillSelectSQL = `
	SELECT id, workspace_id, slug, name, description, category, status, owner, tags,
		instructions, expected_context, output_behavior, related_tool_ids, agent_ids,
		created_at, updated_at
	FROM skills`

// bindingSelectSQL resolves promptName and promptVersion server-side.
// promptVersion is 'v' plus the latest prompt_versions.version, e.g. "v3".
// Ordered by prompt name (then id, then role) for deterministic responses.
const bindingSelectSQL = `
	SELECT b.skill_id, b.prompt_id, p.name,
		'v' || COALESCE((SELECT MAX(pv.version) FROM prompt_versions pv WHERE pv.prompt_id = p.id), 0)::text,
		b.role
	FROM skill_prompt_bindings b
	JOIN prompts p ON p.id = b.prompt_id
	WHERE b.skill_id = ANY($1)
	ORDER BY p.name ASC, b.prompt_id ASC, b.role ASC`

func (r Repository) List(ctx context.Context, workspaceID string) ([]Skill, error) {
	rows, err := r.pool.Query(ctx, skillSelectSQL+` WHERE workspace_id = $1 AND status <> 'archived' ORDER BY updated_at DESC, name ASC`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	skills := make([]Skill, 0)
	for rows.Next() {
		var skill Skill
		if err := rows.Scan(skillScanDest(&skill)...); err != nil {
			return nil, err
		}
		skills = append(skills, skill)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if err := r.attachBindings(ctx, skills); err != nil {
		return nil, err
	}
	return skills, nil
}

func (r Repository) Get(ctx context.Context, workspaceID string, skillID string) (Skill, error) {
	var skill Skill
	err := r.pool.QueryRow(ctx, skillSelectSQL+` WHERE workspace_id = $1 AND id = $2 AND status <> 'archived'`, workspaceID, skillID).Scan(skillScanDest(&skill)...)
	if err != nil {
		return Skill{}, err
	}

	skills := []Skill{skill}
	if err := r.attachBindings(ctx, skills); err != nil {
		return Skill{}, err
	}
	return skills[0], nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertSkillRequest) (Skill, error) {
	req.applyDefaults()
	skillID, err := id.New("skill")
	if err != nil {
		return Skill{}, err
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Skill{}, err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `
		INSERT INTO skills (id, workspace_id, slug, name, description, category, status, owner, tags,
			instructions, expected_context, output_behavior, related_tool_ids, agent_ids)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
	`, skillID, workspaceID, req.Slug, req.Name, req.Description, req.Category, req.Status, req.Owner, req.Tags,
		req.Instructions, req.ExpectedContext, req.OutputBehavior, req.RelatedToolIDs, req.AgentIDs)
	if err != nil {
		return Skill{}, err
	}

	if err := insertBindings(ctx, tx, skillID, req.PromptBindings); err != nil {
		return Skill{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Skill{}, err
	}

	skill, err := r.Get(ctx, workspaceID, skillID)
	if err != nil {
		return Skill{}, fmt.Errorf("created skill was not found: %w", err)
	}
	return skill, nil
}

// Update replaces the whole skill (PATCH semantics per contract): the skills
// row is updated (slug immutable) and the prompt bindings are replaced, all
// in one transaction.
func (r Repository) Update(ctx context.Context, workspaceID string, skillID string, req UpsertSkillRequest) (Skill, error) {
	req.applyDefaults()

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Skill{}, err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `
		UPDATE skills SET name=$1, description=$2, category=$3, status=$4, owner=$5, tags=$6,
			instructions=$7, expected_context=$8, output_behavior=$9, related_tool_ids=$10, agent_ids=$11,
			updated_at=NOW()
		WHERE workspace_id=$12 AND id=$13 AND status <> 'archived'
	`, req.Name, req.Description, req.Category, req.Status, req.Owner, req.Tags,
		req.Instructions, req.ExpectedContext, req.OutputBehavior, req.RelatedToolIDs, req.AgentIDs,
		workspaceID, skillID)
	if err != nil {
		return Skill{}, err
	}
	if tag.RowsAffected() == 0 {
		return Skill{}, pgx.ErrNoRows
	}

	if _, err := tx.Exec(ctx, `DELETE FROM skill_prompt_bindings WHERE skill_id = $1`, skillID); err != nil {
		return Skill{}, err
	}
	if err := insertBindings(ctx, tx, skillID, req.PromptBindings); err != nil {
		return Skill{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return Skill{}, err
	}

	skill, err := r.Get(ctx, workspaceID, skillID)
	if err != nil {
		return Skill{}, fmt.Errorf("updated skill was not found: %w", err)
	}
	return skill, nil
}

// Delete soft-deletes by archiving and returns the skill name (for the audit
// trail). Archived skills are excluded from reads, so archiving an
// already-archived id reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, skillID string) (string, error) {
	var name string
	err := r.pool.QueryRow(ctx, `
		UPDATE skills SET status='archived', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
		RETURNING name
	`, workspaceID, skillID).Scan(&name)
	if err != nil {
		return "", err
	}
	return name, nil
}

// attachBindings loads the resolved prompt bindings for the given skills.
// Every skill ends up with a non-nil PromptBindings slice.
func (r Repository) attachBindings(ctx context.Context, skills []Skill) error {
	if len(skills) == 0 {
		return nil
	}

	skillIDs := make([]string, len(skills))
	byID := make(map[string]*Skill, len(skills))
	for i := range skills {
		skills[i].PromptBindings = make([]PromptBinding, 0)
		skillIDs[i] = skills[i].ID
		byID[skills[i].ID] = &skills[i]
	}

	rows, err := r.pool.Query(ctx, bindingSelectSQL, skillIDs)
	if err != nil {
		return err
	}
	defer rows.Close()

	for rows.Next() {
		var skillID string
		var binding PromptBinding
		if err := rows.Scan(&skillID, &binding.PromptID, &binding.PromptName, &binding.PromptVersion, &binding.Role); err != nil {
			return err
		}
		if skill, ok := byID[skillID]; ok {
			skill.PromptBindings = append(skill.PromptBindings, binding)
		}
	}
	return rows.Err()
}

func insertBindings(ctx context.Context, tx pgx.Tx, skillID string, bindings []UpsertPromptBinding) error {
	for _, binding := range bindings {
		_, err := tx.Exec(ctx, `
			INSERT INTO skill_prompt_bindings (skill_id, prompt_id, role) VALUES ($1, $2, $3)
		`, skillID, binding.PromptID, binding.Role)
		if err != nil {
			return err
		}
	}
	return nil
}

func skillScanDest(skill *Skill) []any {
	return []any{
		&skill.ID, &skill.WorkspaceID, &skill.Slug, &skill.Name, &skill.Description, &skill.Category,
		&skill.Status, &skill.Owner, &skill.Tags, &skill.Instructions, &skill.ExpectedContext,
		&skill.OutputBehavior, &skill.RelatedToolIDs, &skill.AgentIDs, &skill.CreatedAt, &skill.UpdatedAt,
	}
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

// IsUnknownPrompt reports whether err is a foreign-key violation on
// skill_prompt_bindings, i.e. the request referenced a prompt id that does
// not exist.
func IsUnknownPrompt(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503" && pgErr.TableName == "skill_prompt_bindings"
}

func (r *UpsertSkillRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Category == "" {
		r.Category = "general"
	}
	// nil slices insert SQL NULL, violating the columns' NOT NULL constraints.
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.RelatedToolIDs == nil {
		r.RelatedToolIDs = []string{}
	}
	if r.AgentIDs == nil {
		r.AgentIDs = []string{}
	}
	for i := range r.PromptBindings {
		if r.PromptBindings[i].Role == "" {
			r.PromptBindings[i].Role = "primary"
		}
	}
}
