package skills

import (
	"context"
	"fmt"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestIsNotFound(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{name: "bare ErrNoRows", err: pgx.ErrNoRows, want: true},
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get skill: %w", pgx.ErrNoRows), want: true},
		{name: "other error", err: fmt.Errorf("boom"), want: false},
		{name: "nil", err: nil, want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsNotFound(tt.err); got != tt.want {
				t.Fatalf("IsNotFound(%v) = %v, want %v", tt.err, got, tt.want)
			}
		})
	}
}

// createPromptFixture inserts a prompt with the given number of versions
// directly (the prompts repository is not this package's concern). Rows are
// removed by the testdb workspace cleanup.
func createPromptFixture(t *testing.T, pool *pgxpool.Pool, workspaceID string, name string, versions int) string {
	t.Helper()
	ctx := context.Background()

	promptID, err := id.New("prompt")
	if err != nil {
		t.Fatalf("generate prompt id: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO prompts (id, workspace_id, slug, name) VALUES ($1, $2, $3, $4)
	`, promptID, workspaceID, id.Slug(name), name)
	if err != nil {
		t.Fatalf("insert prompt fixture: %v", err)
	}

	for v := 1; v <= versions; v++ {
		versionID, err := id.New("promptver")
		if err != nil {
			t.Fatalf("generate prompt version id: %v", err)
		}
		_, err = pool.Exec(ctx, `
			INSERT INTO prompt_versions (id, prompt_id, version, template) VALUES ($1, $2, $3, 'hello {{name}}')
		`, versionID, promptID, v)
		if err != nil {
			t.Fatalf("insert prompt version fixture: %v", err)
		}
	}
	return promptID
}

func TestRepositoryCRUD(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	repo := NewRepository(pool)
	ctx := context.Background()

	alphaID := createPromptFixture(t, pool, ws, "Alpha Prompt", 3)
	betaID := createPromptFixture(t, pool, ws, "Beta Prompt", 1)

	created, err := repo.Create(ctx, ws, UpsertSkillRequest{
		Name: "  Order Lookup  ",
		PromptBindings: []UpsertPromptBinding{
			{PromptID: betaID, Role: "fallback"},
			{PromptID: alphaID}, // role defaults to "primary"
		},
	})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("create applies defaults and resolves bindings", func(t *testing.T) {
		if created.Name != "Order Lookup" {
			t.Fatalf("name = %q, want trimmed %q", created.Name, "Order Lookup")
		}
		if created.Slug != "order-lookup" {
			t.Fatalf("slug = %q, want %q", created.Slug, "order-lookup")
		}
		if created.Status != "draft" || created.Category != "general" {
			t.Fatalf("(status, category) = (%q, %q), want (draft, general)", created.Status, created.Category)
		}
		if created.Tags == nil || len(created.Tags) != 0 {
			t.Fatalf("tags = %#v, want empty non-nil slice", created.Tags)
		}
		if created.RelatedToolIDs == nil || created.AgentIDs == nil {
			t.Fatalf("relatedToolIds/agentIds must be non-nil, got %#v / %#v", created.RelatedToolIDs, created.AgentIDs)
		}

		want := []PromptBinding{
			{PromptID: alphaID, PromptName: "Alpha Prompt", PromptVersion: "v3", Role: "primary"},
			{PromptID: betaID, PromptName: "Beta Prompt", PromptVersion: "v1", Role: "fallback"},
		}
		if len(created.PromptBindings) != len(want) {
			t.Fatalf("bindings = %#v, want %d entries", created.PromptBindings, len(want))
		}
		for i, b := range want {
			if created.PromptBindings[i] != b {
				t.Fatalf("binding[%d] = %#v, want %#v", i, created.PromptBindings[i], b)
			}
		}
	})

	t.Run("create with nil binding list yields empty array", func(t *testing.T) {
		skill, err := repo.Create(ctx, ws, UpsertSkillRequest{Name: "Bare Skill"})
		if err != nil {
			t.Fatalf("Create() error = %v", err)
		}
		if skill.PromptBindings == nil || len(skill.PromptBindings) != 0 {
			t.Fatalf("promptBindings = %#v, want empty non-nil slice", skill.PromptBindings)
		}
	})

	t.Run("create with unknown prompt id fails with FK violation", func(t *testing.T) {
		_, err := repo.Create(ctx, ws, UpsertSkillRequest{
			Name:           "Broken Skill",
			PromptBindings: []UpsertPromptBinding{{PromptID: "prompt_missing"}},
		})
		if !IsUnknownPrompt(err) {
			t.Fatalf("Create() error = %v, want unknown-prompt FK violation", err)
		}
		if _, err := repo.Get(ctx, ws, "prompt_missing"); !IsNotFound(err) {
			t.Fatalf("skill row must not exist after rollback, Get() error = %v", err)
		}
	})

	t.Run("update replaces bindings and keeps slug", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertSkillRequest{
			Name:           "Order Lookup v2",
			Status:         "active",
			Tags:           []string{"orders"},
			PromptBindings: []UpsertPromptBinding{{PromptID: betaID, Role: "primary"}},
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.Name != "Order Lookup v2" || updated.Status != "active" {
			t.Fatalf("updated metadata = (%q, %q), want (Order Lookup v2, active)", updated.Name, updated.Status)
		}
		if updated.Slug != created.Slug {
			t.Fatalf("slug changed on update: %q -> %q", created.Slug, updated.Slug)
		}
		want := PromptBinding{PromptID: betaID, PromptName: "Beta Prompt", PromptVersion: "v1", Role: "primary"}
		if len(updated.PromptBindings) != 1 || updated.PromptBindings[0] != want {
			t.Fatalf("bindings = %#v, want exactly [%#v]", updated.PromptBindings, want)
		}
	})

	t.Run("update with unknown prompt id fails and rolls back", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, created.ID, UpsertSkillRequest{
			Name:           "Order Lookup v3",
			PromptBindings: []UpsertPromptBinding{{PromptID: "prompt_missing"}},
		})
		if !IsUnknownPrompt(err) {
			t.Fatalf("Update() error = %v, want unknown-prompt FK violation", err)
		}
		current, err := repo.Get(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Get() after failed update error = %v", err)
		}
		if current.Name != "Order Lookup v2" || len(current.PromptBindings) != 1 {
			t.Fatalf("skill mutated despite rollback: %#v", current)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "skill_missing", UpsertSkillRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("delete archives and hides the skill", func(t *testing.T) {
		name, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if name != "Order Lookup v2" {
			t.Fatalf("Delete() name = %q, want %q", name, "Order Lookup v2")
		}
		if _, err := repo.Get(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("Get() after delete error = %v, want not-found", err)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		if len(list) != 1 || list[0].Name != "Bare Skill" {
			t.Fatalf("List() after delete = %#v, want only Bare Skill", list)
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
