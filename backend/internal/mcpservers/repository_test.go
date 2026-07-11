package mcpservers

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
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get mcp server: %w", pgx.ErrNoRows), want: true},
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

	created, err := repo.Create(ctx, ws, UpsertMcpServerRequest{
		Name:     "  Billing MCP  ",
		Endpoint: "https://mcp.example.com/billing",
	})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("create applies defaults and never returns nil arrays", func(t *testing.T) {
		if created.Name != "Billing MCP" {
			t.Fatalf("name = %q, want trimmed %q", created.Name, "Billing MCP")
		}
		if created.Slug != "billing-mcp" {
			t.Fatalf("slug = %q, want %q", created.Slug, "billing-mcp")
		}
		if created.Transport != "http" || created.AuthMode != "none" || created.Status != "draft" {
			t.Fatalf("defaults = (%q, %q, %q), want (http, none, draft)",
				created.Transport, created.AuthMode, created.Status)
		}
		if created.SecretRef != nil {
			t.Fatalf("secretRef = %v, want nil", *created.SecretRef)
		}
		if created.Tags == nil || len(created.Tags) != 0 {
			t.Fatalf("tags = %#v, want empty non-nil slice", created.Tags)
		}
		if created.AgentIDs == nil || len(created.AgentIDs) != 0 {
			t.Fatalf("agentIds = %#v, want empty non-nil slice", created.AgentIDs)
		}
		if created.ToolCount != 0 {
			t.Fatalf("toolCount = %d, want 0", created.ToolCount)
		}
		if created.LastHeartbeatAt != nil {
			t.Fatalf("lastHeartbeatAt = %v, want nil", created.LastHeartbeatAt)
		}
	})

	t.Run("create stores secretRef as a reference", func(t *testing.T) {
		server, err := repo.Create(ctx, ws, UpsertMcpServerRequest{
			Name:      "Secured MCP",
			Endpoint:  "https://mcp.example.com/secured",
			AuthMode:  "api_key",
			SecretRef: "projects/p/secrets/mcp-key/versions/1",
		})
		if err != nil {
			t.Fatalf("Create() error = %v", err)
		}
		if server.SecretRef == nil || *server.SecretRef != "projects/p/secrets/mcp-key/versions/1" {
			t.Fatalf("secretRef = %v, want the reference string", server.SecretRef)
		}
	})

	t.Run("update replaces mutable fields and keeps slug", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertMcpServerRequest{
			Name:      "Billing MCP v2",
			Endpoint:  "https://mcp.example.com/billing/v2",
			Transport: "sse",
			AuthMode:  "oauth",
			SecretRef: "projects/p/secrets/billing/versions/2",
			Status:    "healthy",
			Owner:     "platform-team",
			Tags:      []string{"billing"},
			AgentIDs:  []string{"agent_1", "agent_2"},
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.Slug != created.Slug {
			t.Fatalf("slug changed on update: %q -> %q", created.Slug, updated.Slug)
		}
		if updated.Name != "Billing MCP v2" || updated.Endpoint != "https://mcp.example.com/billing/v2" {
			t.Fatalf("updated = (%q, %q)", updated.Name, updated.Endpoint)
		}
		if updated.Transport != "sse" || updated.AuthMode != "oauth" || updated.Status != "healthy" {
			t.Fatalf("updated fields = (%q, %q, %q), want (sse, oauth, healthy)",
				updated.Transport, updated.AuthMode, updated.Status)
		}
		if updated.SecretRef == nil || *updated.SecretRef != "projects/p/secrets/billing/versions/2" {
			t.Fatalf("secretRef = %v", updated.SecretRef)
		}
		if len(updated.Tags) != 1 || updated.Tags[0] != "billing" {
			t.Fatalf("tags = %#v", updated.Tags)
		}
		if len(updated.AgentIDs) != 2 {
			t.Fatalf("agentIds = %#v", updated.AgentIDs)
		}
		if !updated.UpdatedAt.After(created.UpdatedAt) {
			t.Fatalf("updatedAt not bumped: %v -> %v", created.UpdatedAt, updated.UpdatedAt)
		}
	})

	t.Run("update clears secretRef when empty", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertMcpServerRequest{
			Name:     "Billing MCP v2",
			Endpoint: "https://mcp.example.com/billing/v2",
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.SecretRef != nil {
			t.Fatalf("secretRef = %v, want nil after clearing", *updated.SecretRef)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "mcpsrv_missing", UpsertMcpServerRequest{Name: "x", Endpoint: "https://x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("delete marks offline but keeps the server readable", func(t *testing.T) {
		name, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if name == "" {
			t.Fatalf("Delete() returned empty name")
		}
		got, err := repo.Get(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Get() after delete error = %v", err)
		}
		if got.Status != "offline" {
			t.Fatalf("status after delete = %q, want offline", got.Status)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		found := false
		for _, server := range list {
			if server.ID == created.ID {
				found = true
			}
		}
		if !found {
			t.Fatalf("List() no longer includes offline server %s", created.ID)
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
