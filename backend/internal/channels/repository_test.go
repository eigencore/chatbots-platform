package channels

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
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get channel: %w", pgx.ErrNoRows), want: true},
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

	created, err := repo.Create(ctx, ws, UpsertChannelRequest{Name: "  Intercom Support  "})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("create applies defaults", func(t *testing.T) {
		if created.Name != "Intercom Support" {
			t.Fatalf("name = %q, want trimmed %q", created.Name, "Intercom Support")
		}
		if created.Slug != "intercom-support" {
			t.Fatalf("slug = %q, want %q", created.Slug, "intercom-support")
		}
		if created.Provider != "api" || created.Status != "draft" {
			t.Fatalf("(provider, status) = (%q, %q), want (api, draft)", created.Provider, created.Status)
		}
		if created.Tags == nil || len(created.Tags) != 0 {
			t.Fatalf("tags = %#v, want empty non-nil slice", created.Tags)
		}
		if want := "/api/v1/channels/" + created.ID + "/webhook"; created.WebhookURL != want {
			t.Fatalf("webhookUrl = %q, want %q", created.WebhookURL, want)
		}
		if created.EventCount24h != 0 {
			t.Fatalf("eventCount24h = %d, want 0", created.EventCount24h)
		}
		if created.SecretRef != nil {
			t.Fatalf("secretRef = %v, want nil", *created.SecretRef)
		}
		if created.LastEventAt != nil {
			t.Fatalf("lastEventAt = %v, want nil", *created.LastEventAt)
		}
		if string(created.ConfigJSON) != `{}` {
			t.Fatalf("configJson = %s, want {}", created.ConfigJSON)
		}
	})

	t.Run("update replaces fields and bumps updatedAt", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertChannelRequest{
			Slug:       "ignored-slug",
			Name:       "Intercom Support v2",
			Provider:   "intercom",
			Status:     "connected",
			AgentID:    "agent_123",
			Inbox:      "support",
			Owner:      "alejandro",
			Tags:       []string{"prod", "support"},
			ConfigJSON: []byte(`{"region":"us"}`),
			SecretRef:  "sm://intercom-token",
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.Name != "Intercom Support v2" || updated.Provider != "intercom" || updated.Status != "connected" {
			t.Fatalf("updated = (%q, %q, %q)", updated.Name, updated.Provider, updated.Status)
		}
		if updated.AgentID != "agent_123" || updated.Inbox != "support" || updated.Owner != "alejandro" {
			t.Fatalf("updated refs = (%q, %q, %q)", updated.AgentID, updated.Inbox, updated.Owner)
		}
		if len(updated.Tags) != 2 || updated.Tags[0] != "prod" || updated.Tags[1] != "support" {
			t.Fatalf("updated tags = %#v", updated.Tags)
		}
		if updated.SecretRef == nil || *updated.SecretRef != "sm://intercom-token" {
			t.Fatalf("updated secretRef = %v, want sm://intercom-token", updated.SecretRef)
		}
		if updated.Slug != created.Slug {
			t.Fatalf("slug changed on update: %q -> %q", created.Slug, updated.Slug)
		}
		if !updated.UpdatedAt.After(created.UpdatedAt) {
			t.Fatalf("updatedAt not bumped: %v -> %v", created.UpdatedAt, updated.UpdatedAt)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "channel_missing", UpsertChannelRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("get unknown id is not found", func(t *testing.T) {
		_, err := repo.Get(ctx, ws, "channel_missing")
		if !IsNotFound(err) {
			t.Fatalf("Get() error = %v, want not-found", err)
		}
	})

	t.Run("delete disables but keeps the channel visible", func(t *testing.T) {
		deleted, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if deleted.Status != "disabled" {
			t.Fatalf("deleted status = %q, want disabled", deleted.Status)
		}
		got, err := repo.Get(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Get() after delete error = %v", err)
		}
		if got.Status != "disabled" {
			t.Fatalf("Get() after delete status = %q, want disabled", got.Status)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		if len(list) != 1 {
			t.Fatalf("List() after delete returned %d channels, want 1", len(list))
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
