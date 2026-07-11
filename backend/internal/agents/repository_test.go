package agents

import (
	"context"
	"fmt"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5"
)

func TestIsNotFound(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{name: "bare ErrNoRows", err: pgx.ErrNoRows, want: true},
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get agent: %w", pgx.ErrNoRows), want: true},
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

func TestRepositoryCRUD(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	repo := NewRepository(pool)
	ctx := context.Background()

	created, err := repo.Create(ctx, ws, CreateAgentRequest{Name: "Support Agent"})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.LatestVersion.Version != 1 {
		t.Fatalf("created version = %d, want 1", created.LatestVersion.Version)
	}

	t.Run("update creates a new version", func(t *testing.T) {
		req := CreateAgentRequest{Name: "Support Agent v2", Status: "active"}
		req.Version.ModelID = "anthropic/claude-sonnet-5"
		updated, err := repo.Update(ctx, ws, created.ID, req)
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.LatestVersion.Version != 2 {
			t.Fatalf("updated version = %d, want 2", updated.LatestVersion.Version)
		}
		if updated.Name != "Support Agent v2" || updated.Status != "active" {
			t.Fatalf("updated metadata = (%q, %q), want (Support Agent v2, active)", updated.Name, updated.Status)
		}
		if updated.LatestVersion.ModelID != "anthropic/claude-sonnet-5" {
			t.Fatalf("updated modelId = %q", updated.LatestVersion.ModelID)
		}
		if updated.Slug != created.Slug {
			t.Fatalf("slug changed on update: %q -> %q", created.Slug, updated.Slug)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "agent_missing", CreateAgentRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("delete archives and hides the agent", func(t *testing.T) {
		name, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if name != "Support Agent v2" {
			t.Fatalf("Delete() name = %q, want Support Agent v2", name)
		}
		if _, err := repo.Get(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("Get() after delete error = %v, want not-found", err)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		if len(list) != 0 {
			t.Fatalf("List() after delete returned %d agents, want 0", len(list))
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
