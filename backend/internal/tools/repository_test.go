package tools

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
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get tool: %w", pgx.ErrNoRows), want: true},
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

	created, err := repo.Create(ctx, ws, CreateToolRequest{Name: "Order Lookup"})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}
	if created.LatestVersion.Version != 1 {
		t.Fatalf("created version = %d, want 1", created.LatestVersion.Version)
	}

	t.Run("update creates a new version", func(t *testing.T) {
		req := CreateToolRequest{Name: "Order Lookup v2", Status: "enabled", Tags: []string{"crm"}}
		req.Version.InvocationType = "http"
		req.Version.TimeoutMs = 5000
		updated, err := repo.Update(ctx, ws, created.ID, req)
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.LatestVersion.Version != 2 {
			t.Fatalf("updated version = %d, want 2", updated.LatestVersion.Version)
		}
		if updated.Name != "Order Lookup v2" || updated.Status != "enabled" {
			t.Fatalf("updated metadata = (%q, %q), want (Order Lookup v2, enabled)", updated.Name, updated.Status)
		}
		if updated.LatestVersion.TimeoutMs != 5000 {
			t.Fatalf("updated timeoutMs = %d, want 5000", updated.LatestVersion.TimeoutMs)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "tool_missing", CreateToolRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("delete archives and hides the tool", func(t *testing.T) {
		name, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if name != "Order Lookup v2" {
			t.Fatalf("Delete() name = %q, want Order Lookup v2", name)
		}
		if _, err := repo.Get(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("Get() after delete error = %v, want not-found", err)
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
