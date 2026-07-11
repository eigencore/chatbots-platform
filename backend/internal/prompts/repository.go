package prompts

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

func (r Repository) List(ctx context.Context, workspaceID string) ([]Prompt, error) {
	rows, err := r.pool.Query(ctx, promptSelectSQL+` WHERE p.workspace_id = $1 AND p.status <> 'deleted' ORDER BY p.updated_at DESC, p.name ASC`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	prompts := make([]Prompt, 0)
	for rows.Next() {
		var prompt Prompt
		if err := scanPrompt(rows, &prompt); err != nil {
			return nil, err
		}
		prompts = append(prompts, prompt)
	}
	return prompts, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, promptID string) (Prompt, error) {
	var prompt Prompt
	err := r.pool.QueryRow(ctx, promptSelectSQL+` WHERE p.workspace_id = $1 AND p.id = $2 AND p.status <> 'deleted'`, workspaceID, promptID).Scan(promptScanDest(&prompt)...)
	if err != nil {
		return Prompt{}, err
	}
	return prompt, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertPromptRequest, actor Actor) (Prompt, string, string, error) {
	req.applyDefaults()
	promptID, err := id.New("prompt")
	if err != nil {
		return Prompt{}, "", "", err
	}
	versionID, err := id.New("promptver")
	if err != nil {
		return Prompt{}, "", "", err
	}
	auditID, err := id.New("aud")
	if err != nil {
		return Prompt{}, "", "", err
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Prompt{}, "", "", err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `INSERT INTO prompts (id, workspace_id, slug, name, description, folder, agent_ref, status, owner, tags) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, promptID, workspaceID, id.Slug(req.Name), req.Name, req.Description, req.Folder, req.Agent, req.Status, req.Owner, req.Tags)
	if err != nil {
		return Prompt{}, "", "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO prompt_versions (id, prompt_id, version, editor_mode, template, variables, change_summary, created_by, published_at) VALUES ($1,$2,1,$3,$4,$5,$6,$7,CASE WHEN $8 = 'published' THEN NOW() ELSE NULL END)`, versionID, promptID, req.EditorMode, req.Template, req.Variables, req.ChangeSummary, actor.Email, req.Status)
	if err != nil {
		return Prompt{}, "", "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO prompt_audit_events (id, workspace_id, prompt_id, prompt_version_id, actor_id, actor_email, action, diff_json) VALUES ($1,$2,$3,$4,$5,$6,'created','{}'::jsonb)`, auditID, workspaceID, promptID, versionID, actor.ID, actor.Email)
	if err != nil {
		return Prompt{}, "", "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return Prompt{}, "", "", err
	}

	prompt, err := r.Get(ctx, workspaceID, promptID)
	return prompt, versionID, auditID, err
}

func (r Repository) Update(ctx context.Context, workspaceID string, promptID string, req UpsertPromptRequest, actor Actor) (Prompt, string, string, error) {
	req.applyDefaults()
	current, err := r.Get(ctx, workspaceID, promptID)
	if err != nil {
		return Prompt{}, "", "", err
	}
	versionID, err := id.New("promptver")
	if err != nil {
		return Prompt{}, "", "", err
	}
	auditID, err := id.New("aud")
	if err != nil {
		return Prompt{}, "", "", err
	}
	nextVersion := versionNumber(current.Version) + 1

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Prompt{}, "", "", err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `UPDATE prompts SET name=$1, description=$2, folder=$3, agent_ref=$4, status=$5, owner=$6, tags=$7, updated_at=NOW() WHERE workspace_id=$8 AND id=$9`, req.Name, req.Description, req.Folder, req.Agent, req.Status, req.Owner, req.Tags, workspaceID, promptID)
	if err != nil {
		return Prompt{}, "", "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO prompt_versions (id, prompt_id, version, editor_mode, template, variables, change_summary, created_by, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9 = 'published' THEN NOW() ELSE NULL END)`, versionID, promptID, nextVersion, req.EditorMode, req.Template, req.Variables, req.ChangeSummary, actor.Email, req.Status)
	if err != nil {
		return Prompt{}, "", "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO prompt_audit_events (id, workspace_id, prompt_id, prompt_version_id, actor_id, actor_email, action, diff_json) VALUES ($1,$2,$3,$4,$5,$6,'updated','{}'::jsonb)`, auditID, workspaceID, promptID, versionID, actor.ID, actor.Email)
	if err != nil {
		return Prompt{}, "", "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return Prompt{}, "", "", err
	}

	prompt, err := r.Get(ctx, workspaceID, promptID)
	return prompt, versionID, auditID, err
}

func (r Repository) Delete(ctx context.Context, workspaceID string, promptID string, actor Actor) (Prompt, string, error) {
	current, err := r.Get(ctx, workspaceID, promptID)
	if err != nil {
		return Prompt{}, "", err
	}
	auditID, err := id.New("aud")
	if err != nil {
		return Prompt{}, "", err
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Prompt{}, "", err
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `UPDATE prompts SET status='deleted', updated_at=NOW() WHERE workspace_id=$1 AND id=$2`, workspaceID, promptID)
	if err != nil {
		return Prompt{}, "", err
	}
	_, err = tx.Exec(ctx, `INSERT INTO prompt_audit_events (id, workspace_id, prompt_id, prompt_version_id, actor_id, actor_email, action, diff_json) VALUES ($1,$2,$3,$4,$5,$6,'deleted','{}'::jsonb)`, auditID, workspaceID, promptID, current.VersionID, actor.ID, actor.Email)
	if err != nil {
		return Prompt{}, "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return Prompt{}, "", err
	}
	current.Status = "deleted"
	return current, auditID, nil
}

func (r Repository) ListVersions(ctx context.Context, workspaceID string, promptID string) ([]PromptVersion, error) {
	rows, err := r.pool.Query(ctx, `SELECT v.id, v.prompt_id, 'v' || v.version::text, v.editor_mode, v.template, v.variables, v.change_summary, v.git_commit_sha, v.created_by, v.created_at FROM prompt_versions v JOIN prompts p ON p.id=v.prompt_id WHERE p.workspace_id=$1 AND p.id=$2 ORDER BY v.version DESC`, workspaceID, promptID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	versions := make([]PromptVersion, 0)
	for rows.Next() {
		var version PromptVersion
		if err := rows.Scan(&version.ID, &version.PromptID, &version.Version, &version.EditorMode, &version.Template, &version.Variables, &version.ChangeSummary, &version.GitCommitSHA, &version.CreatedBy, &version.CreatedAt); err != nil {
			return nil, err
		}
		versions = append(versions, version)
	}
	return versions, rows.Err()
}

func (r Repository) ListAudit(ctx context.Context, workspaceID string, promptID string) ([]AuditEvent, error) {
	rows, err := r.pool.Query(ctx, `SELECT id, prompt_id, prompt_version_id, actor_id, actor_email, action, COALESCE(diff_json->>'gitDiff', ''), git_commit_sha, created_at FROM prompt_audit_events WHERE workspace_id=$1 AND prompt_id=$2 ORDER BY created_at DESC`, workspaceID, promptID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := make([]AuditEvent, 0)
	for rows.Next() {
		var event AuditEvent
		if err := rows.Scan(&event.ID, &event.PromptID, &event.PromptVersionID, &event.ActorID, &event.ActorEmail, &event.Action, &event.Diff, &event.GitCommitSHA, &event.CreatedAt); err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

func (r Repository) AttachGit(ctx context.Context, versionID string, auditID string, sha string, diff string) error {
	diffJSON, err := json.Marshal(map[string]string{"gitDiff": diff})
	if err != nil {
		return err
	}
	_, err = r.pool.Exec(ctx, `UPDATE prompt_versions SET git_commit_sha=$1 WHERE id=$2`, sha, versionID)
	if err != nil {
		return err
	}
	_, err = r.pool.Exec(ctx, `UPDATE prompt_audit_events SET git_commit_sha=$1, diff_json=$2 WHERE id=$3`, sha, diffJSON, auditID)
	return err
}

const promptSelectSQL = `
	SELECT p.id, p.workspace_id, p.slug, p.name, p.description, p.folder, p.agent_ref, p.status, p.owner, p.tags,
		v.editor_mode, v.template, v.variables, 'v' || v.version::text, v.id, v.git_commit_sha,
		p.created_at, p.updated_at
	FROM prompts p
	JOIN LATERAL (
		SELECT * FROM prompt_versions pv WHERE pv.prompt_id=p.id ORDER BY pv.version DESC LIMIT 1
	) v ON TRUE`

type promptScanner interface{ Scan(dest ...any) error }

func scanPrompt(row promptScanner, prompt *Prompt) error { return row.Scan(promptScanDest(prompt)...) }

func promptScanDest(prompt *Prompt) []any {
	return []any{&prompt.ID, &prompt.WorkspaceID, &prompt.Slug, &prompt.Name, &prompt.Description, &prompt.Folder, &prompt.Agent, &prompt.Status, &prompt.Owner, &prompt.Tags, &prompt.EditorMode, &prompt.Template, &prompt.Variables, &prompt.Version, &prompt.VersionID, &prompt.GitCommitSHA, &prompt.CreatedAt, &prompt.UpdatedAt}
}

func (r *UpsertPromptRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Folder == "" {
		r.Folder = "general"
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Tags == nil {
		r.Tags = []string{} // nil inserts SQL NULL, violating tags NOT NULL
	}
	if r.EditorMode == "" {
		r.EditorMode = "markdown"
	}
	if len(r.Variables) == 0 {
		r.Variables = detectVariables(r.Template)
	}
}

func detectVariables(template string) []string {
	seen := map[string]bool{}
	vars := []string{}
	parts := strings.Split(template, "{{")
	for _, part := range parts[1:] {
		end := strings.Index(part, "}}")
		if end < 0 {
			continue
		}
		name := strings.TrimSpace(part[:end])
		if name != "" && !seen[name] {
			seen[name] = true
			vars = append(vars, name)
		}
	}
	return vars
}

func versionNumber(version string) int {
	var n int
	_, _ = fmt.Sscanf(version, "v%d", &n)
	return n
}

func IsNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
