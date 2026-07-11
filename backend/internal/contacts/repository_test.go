package contacts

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
		{name: "wrapped ErrNoRows", err: fmt.Errorf("get contact: %w", pgx.ErrNoRows), want: true},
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

	created, err := repo.Create(ctx, ws, UpsertContactRequest{Name: "  Jane Doe  "})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("create applies defaults and trims name", func(t *testing.T) {
		if created.Name != "Jane Doe" {
			t.Fatalf("created name = %q, want %q", created.Name, "Jane Doe")
		}
		if created.PrimaryChannel != "api" || created.Status != "active" || created.Consent != "unknown" {
			t.Fatalf("created defaults = (%q, %q, %q), want (api, active, unknown)",
				created.PrimaryChannel, created.Status, created.Consent)
		}
		if created.Tags == nil || len(created.Tags) != 0 {
			t.Fatalf("created tags = %#v, want empty non-nil slice", created.Tags)
		}
		if created.Segments == nil || len(created.Segments) != 0 {
			t.Fatalf("created segments = %#v, want empty non-nil slice", created.Segments)
		}
		if created.ConversationCount != 0 {
			t.Fatalf("created conversationCount = %d, want 0", created.ConversationCount)
		}
		if created.LastSeenAt != nil {
			t.Fatalf("created lastSeenAt = %v, want nil", created.LastSeenAt)
		}
		if created.WorkspaceID != ws {
			t.Fatalf("created workspaceId = %q, want %q", created.WorkspaceID, ws)
		}
	})

	t.Run("duplicate externalId in workspace is rejected", func(t *testing.T) {
		first, err := repo.Create(ctx, ws, UpsertContactRequest{Name: "Ana", ExternalID: "crm-100"})
		if err != nil {
			t.Fatalf("Create() first error = %v", err)
		}
		if first.ExternalID != "crm-100" {
			t.Fatalf("first externalId = %q, want crm-100", first.ExternalID)
		}
		_, err = repo.Create(ctx, ws, UpsertContactRequest{Name: "Ana Duplicate", ExternalID: "crm-100"})
		if !IsUniqueViolation(err) {
			t.Fatalf("Create() duplicate error = %v, want unique violation", err)
		}
	})

	t.Run("multiple contacts with empty externalId are allowed", func(t *testing.T) {
		if _, err := repo.Create(ctx, ws, UpsertContactRequest{Name: "No External A"}); err != nil {
			t.Fatalf("Create() first empty-externalId error = %v", err)
		}
		if _, err := repo.Create(ctx, ws, UpsertContactRequest{Name: "No External B"}); err != nil {
			t.Fatalf("Create() second empty-externalId error = %v", err)
		}
	})

	t.Run("update replaces mutable fields", func(t *testing.T) {
		updated, err := repo.Update(ctx, ws, created.ID, UpsertContactRequest{
			Name:           "Jane Updated",
			Email:          "jane@example.com",
			Phone:          "+58 412 0000000",
			PrimaryChannel: "whatsapp",
			Status:         "blocked",
			Consent:        "granted",
			Owner:          "support-team",
			Tags:           []string{"vip"},
			Segments:       []string{"latam"},
		})
		if err != nil {
			t.Fatalf("Update() error = %v", err)
		}
		if updated.Name != "Jane Updated" || updated.Email != "jane@example.com" || updated.Phone != "+58 412 0000000" {
			t.Fatalf("updated identity = (%q, %q, %q)", updated.Name, updated.Email, updated.Phone)
		}
		if updated.PrimaryChannel != "whatsapp" || updated.Status != "blocked" || updated.Consent != "granted" || updated.Owner != "support-team" {
			t.Fatalf("updated attributes = (%q, %q, %q, %q)", updated.PrimaryChannel, updated.Status, updated.Consent, updated.Owner)
		}
		if len(updated.Tags) != 1 || updated.Tags[0] != "vip" {
			t.Fatalf("updated tags = %#v, want [vip]", updated.Tags)
		}
		if len(updated.Segments) != 1 || updated.Segments[0] != "latam" {
			t.Fatalf("updated segments = %#v, want [latam]", updated.Segments)
		}
		if !updated.UpdatedAt.After(created.UpdatedAt) {
			t.Fatalf("updatedAt did not advance: %v -> %v", created.UpdatedAt, updated.UpdatedAt)
		}
	})

	t.Run("update of unknown id is not found", func(t *testing.T) {
		_, err := repo.Update(ctx, ws, "contact_missing", UpsertContactRequest{Name: "x"})
		if !IsNotFound(err) {
			t.Fatalf("Update() error = %v, want not-found", err)
		}
	})

	t.Run("delete archives and hides the contact", func(t *testing.T) {
		archived, err := repo.Delete(ctx, ws, created.ID)
		if err != nil {
			t.Fatalf("Delete() error = %v", err)
		}
		if archived.Status != "archived" {
			t.Fatalf("deleted status = %q, want archived", archived.Status)
		}
		if _, err := repo.Get(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("Get() after delete error = %v, want not-found", err)
		}
		list, err := repo.List(ctx, ws)
		if err != nil {
			t.Fatalf("List() error = %v", err)
		}
		for _, contact := range list {
			if contact.ID == created.ID {
				t.Fatalf("List() still returns archived contact %s", created.ID)
			}
		}
	})

	t.Run("delete twice is not found", func(t *testing.T) {
		if _, err := repo.Delete(ctx, ws, created.ID); !IsNotFound(err) {
			t.Fatalf("second Delete() error = %v, want not-found", err)
		}
	})
}
