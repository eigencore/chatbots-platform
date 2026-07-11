package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5/pgxpool"
)

// newTestUser creates a user and registers cleanup (cascades sessions,
// identities and memberships).
func newTestUser(t *testing.T, pool *pgxpool.Pool, email string) User {
	t.Helper()
	repo := NewRepository(pool)
	hash, err := HashPassword("a-strong-password")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	user, err := repo.CreateUser(context.Background(), email, "Test User", &hash, "local")
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(context.Background(), `DELETE FROM users WHERE id = $1`, user.ID); err != nil {
			t.Errorf("cleanup user: %v", err)
		}
	})
	return user
}

// newTestOrg creates an org owned by the user and registers cleanup
// (cascades members, invitations; workspaces must be removed first).
func newTestOrg(t *testing.T, pool *pgxpool.Pool, ownerID string) Organization {
	t.Helper()
	repo := NewRepository(pool)
	org, err := repo.CreateOrganization(context.Background(), "Test Org "+ownerID[len(ownerID)-6:], ownerID)
	if err != nil {
		t.Fatalf("CreateOrganization: %v", err)
	}
	t.Cleanup(func() {
		ctx := context.Background()
		if _, err := pool.Exec(ctx, `DELETE FROM workspaces WHERE organization_id = $1`, org.ID); err != nil {
			t.Errorf("cleanup workspaces: %v", err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM organizations WHERE id = $1`, org.ID); err != nil {
			t.Errorf("cleanup organization: %v", err)
		}
	})
	return org
}

func TestUserLifecycle(t *testing.T) {
	pool := testdb.Pool(t)
	repo := NewRepository(pool)
	ctx := context.Background()

	user := newTestUser(t, pool, "User.Lifecycle@Example.COM")

	t.Run("email normalized", func(t *testing.T) {
		if user.Email != "user.lifecycle@example.com" {
			t.Fatalf("email = %q, want lower-cased", user.Email)
		}
	})

	t.Run("lookup by email is case-insensitive", func(t *testing.T) {
		found, err := repo.UserByEmail(ctx, "USER.LIFECYCLE@example.com")
		if err != nil {
			t.Fatalf("UserByEmail: %v", err)
		}
		if found.ID != user.ID {
			t.Fatalf("found %q, want %q", found.ID, user.ID)
		}
	})

	t.Run("duplicate email rejected", func(t *testing.T) {
		hash := "x"
		_, err := repo.CreateUser(ctx, user.Email, "Dup", &hash, "local")
		if !IsUniqueViolation(err) {
			t.Fatalf("err = %v, want unique violation", err)
		}
	})

	t.Run("identity row created", func(t *testing.T) {
		var subject string
		err := pool.QueryRow(ctx, `SELECT subject FROM auth_identities WHERE user_id = $1 AND provider = 'local'`, user.ID).Scan(&subject)
		if err != nil {
			t.Fatalf("identity lookup: %v", err)
		}
		if subject != user.ID {
			t.Fatalf("subject = %q, want user id", subject)
		}
	})
}

func TestLocalProviderAuthenticate(t *testing.T) {
	pool := testdb.Pool(t)
	user := newTestUser(t, pool, "provider@example.com")
	provider := NewLocalProvider(pool)
	ctx := context.Background()

	tests := []struct {
		name     string
		email    string
		password string
		wantErr  error
	}{
		{"valid credentials", user.Email, "a-strong-password", nil},
		{"wrong password", user.Email, "wrong-password!!", ErrInvalidCredentials},
		{"unknown email", "nobody@example.com", "a-strong-password", ErrInvalidCredentials},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			identity, err := provider.Authenticate(ctx, Credentials{Email: tt.email, Password: tt.password})
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("err = %v, want %v", err, tt.wantErr)
			}
			if tt.wantErr == nil && identity.Subject != user.ID {
				t.Fatalf("subject = %q, want %q", identity.Subject, user.ID)
			}
		})
	}

	t.Run("disabled user rejected", func(t *testing.T) {
		if _, err := pool.Exec(ctx, `UPDATE users SET status = 'disabled' WHERE id = $1`, user.ID); err != nil {
			t.Fatalf("disable user: %v", err)
		}
		_, err := provider.Authenticate(ctx, Credentials{Email: user.Email, Password: "a-strong-password"})
		if !errors.Is(err, ErrInvalidCredentials) {
			t.Fatalf("err = %v, want ErrInvalidCredentials", err)
		}
	})
}

func TestSessionLifecycle(t *testing.T) {
	pool := testdb.Pool(t)
	repo := NewRepository(pool)
	user := newTestUser(t, pool, "sessions@example.com")
	ctx := context.Background()

	token, session, err := repo.CreateSession(ctx, user.ID, "127.0.0.1", "go-test")
	if err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if until := time.Until(session.ExpiresAt); until < 29*24*time.Hour {
		t.Fatalf("expiry %v, want ~30 days out", until)
	}

	t.Run("raw token is not stored", func(t *testing.T) {
		var count int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM sessions WHERE token_hash = $1`, token).Scan(&count); err != nil {
			t.Fatalf("query: %v", err)
		}
		if count != 0 {
			t.Fatal("raw token found in token_hash column")
		}
	})

	t.Run("token resolves user", func(t *testing.T) {
		got, _, err := repo.UserByToken(ctx, token)
		if err != nil {
			t.Fatalf("UserByToken: %v", err)
		}
		if got.ID != user.ID {
			t.Fatalf("user = %q, want %q", got.ID, user.ID)
		}
	})

	t.Run("last_seen throttled to once per minute", func(t *testing.T) {
		if _, err := pool.Exec(ctx, `UPDATE sessions SET last_seen_at = NOW() - interval '5 minutes' WHERE id = $1`, session.ID); err != nil {
			t.Fatalf("age session: %v", err)
		}
		if _, _, err := repo.UserByToken(ctx, token); err != nil {
			t.Fatalf("UserByToken: %v", err)
		}
		var lastSeen time.Time
		if err := pool.QueryRow(ctx, `SELECT last_seen_at FROM sessions WHERE id = $1`, session.ID).Scan(&lastSeen); err != nil {
			t.Fatalf("query last_seen: %v", err)
		}
		if time.Since(lastSeen) > time.Minute {
			t.Fatal("stale last_seen_at should have been refreshed")
		}

		refreshed := lastSeen
		if _, _, err := repo.UserByToken(ctx, token); err != nil {
			t.Fatalf("UserByToken: %v", err)
		}
		if err := pool.QueryRow(ctx, `SELECT last_seen_at FROM sessions WHERE id = $1`, session.ID).Scan(&lastSeen); err != nil {
			t.Fatalf("query last_seen: %v", err)
		}
		if !lastSeen.Equal(refreshed) {
			t.Fatal("last_seen_at must not be rewritten within a minute")
		}
	})

	t.Run("expired session rejected", func(t *testing.T) {
		if _, err := pool.Exec(ctx, `UPDATE sessions SET expires_at = NOW() - interval '1 second' WHERE id = $1`, session.ID); err != nil {
			t.Fatalf("expire session: %v", err)
		}
		if _, _, err := repo.UserByToken(ctx, token); !errors.Is(err, ErrNoSession) {
			t.Fatalf("err = %v, want ErrNoSession", err)
		}
		if _, err := pool.Exec(ctx, `UPDATE sessions SET expires_at = NOW() + interval '1 day' WHERE id = $1`, session.ID); err != nil {
			t.Fatalf("restore session: %v", err)
		}
	})

	t.Run("revoke deletes session", func(t *testing.T) {
		if err := repo.RevokeSession(ctx, token); err != nil {
			t.Fatalf("RevokeSession: %v", err)
		}
		if _, _, err := repo.UserByToken(ctx, token); !errors.Is(err, ErrNoSession) {
			t.Fatalf("err = %v, want ErrNoSession after revoke", err)
		}
	})
}

func TestMembershipAndRoles(t *testing.T) {
	pool := testdb.Pool(t)
	repo := NewRepository(pool)
	ctx := context.Background()

	owner := newTestUser(t, pool, "owner@example.com")
	member := newTestUser(t, pool, "member@example.com")
	org := newTestOrg(t, pool, owner.ID)

	t.Run("founder is owner", func(t *testing.T) {
		role, err := repo.RoleInOrganization(ctx, org.ID, owner.ID)
		if err != nil {
			t.Fatalf("RoleInOrganization: %v", err)
		}
		if role != "owner" {
			t.Fatalf("role = %q, want owner", role)
		}
	})

	t.Run("non-member has no role", func(t *testing.T) {
		if _, err := repo.RoleInOrganization(ctx, org.ID, member.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound", err)
		}
	})

	t.Run("workspace role resolution", func(t *testing.T) {
		ws, err := repo.CreateWorkspace(ctx, org.ID, "Test WS", "")
		if err != nil {
			t.Fatalf("CreateWorkspace: %v", err)
		}
		if ws.Timezone != "UTC" {
			t.Fatalf("timezone = %q, want UTC default", ws.Timezone)
		}
		orgID, role, err := repo.RoleForWorkspace(ctx, ws.ID, owner.ID)
		if err != nil {
			t.Fatalf("RoleForWorkspace: %v", err)
		}
		if orgID != org.ID || role != "owner" {
			t.Fatalf("got (%q, %q), want (%q, owner)", orgID, role, org.ID)
		}
		if _, _, err := repo.RoleForWorkspace(ctx, ws.ID, member.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound for non-member", err)
		}
	})

	t.Run("last owner cannot be demoted or removed", func(t *testing.T) {
		if _, err := repo.UpdateMemberRole(ctx, org.ID, owner.ID, "member"); !errors.Is(err, ErrLastOwner) {
			t.Fatalf("demote err = %v, want ErrLastOwner", err)
		}
		if err := repo.RemoveMember(ctx, org.ID, owner.ID); !errors.Is(err, ErrLastOwner) {
			t.Fatalf("remove err = %v, want ErrLastOwner", err)
		}
	})

	t.Run("invitation flow", func(t *testing.T) {
		invitation, err := repo.CreateInvitation(ctx, org.ID, "Member@Example.com", "admin")
		if err != nil {
			t.Fatalf("CreateInvitation: %v", err)
		}
		if invitation.Token == "" {
			t.Fatal("create must return the raw token")
		}
		if invitation.Email != "member@example.com" {
			t.Fatalf("email = %q, want normalized", invitation.Email)
		}

		pending, err := repo.PendingInvitations(ctx, org.ID)
		if err != nil {
			t.Fatalf("PendingInvitations: %v", err)
		}
		if len(pending) != 1 || pending[0].Token != "" {
			t.Fatalf("pending = %+v, want 1 invitation without token", pending)
		}

		found, err := repo.InvitationByToken(ctx, invitation.Token)
		if err != nil {
			t.Fatalf("InvitationByToken: %v", err)
		}
		if err := repo.AcceptInvitation(ctx, found.ID, member.ID); err != nil {
			t.Fatalf("AcceptInvitation: %v", err)
		}

		role, err := repo.RoleInOrganization(ctx, org.ID, member.ID)
		if err != nil || role != "admin" {
			t.Fatalf("role = %q err = %v, want admin", role, err)
		}

		// Second accept must fail: single-use token.
		if err := repo.AcceptInvitation(ctx, found.ID, member.ID); !errors.Is(err, ErrNotFound) {
			t.Fatalf("second accept err = %v, want ErrNotFound", err)
		}
		if _, err := repo.InvitationByToken(ctx, invitation.Token); !errors.Is(err, ErrNotFound) {
			t.Fatalf("accepted token lookup err = %v, want ErrNotFound", err)
		}
	})

	t.Run("owner can be demoted once another owner exists", func(t *testing.T) {
		if _, err := repo.UpdateMemberRole(ctx, org.ID, member.ID, "owner"); err != nil {
			t.Fatalf("promote second owner: %v", err)
		}
		got, err := repo.UpdateMemberRole(ctx, org.ID, owner.ID, "viewer")
		if err != nil {
			t.Fatalf("demote original owner: %v", err)
		}
		if got.Role != "viewer" {
			t.Fatalf("role = %q, want viewer", got.Role)
		}
	})

	t.Run("me payload includes org and workspaces", func(t *testing.T) {
		memberships, err := repo.MembershipsForUser(ctx, owner.ID)
		if err != nil {
			t.Fatalf("MembershipsForUser: %v", err)
		}
		var found bool
		for _, m := range memberships {
			if m.ID == org.ID {
				found = true
				if len(m.Workspaces) != 1 {
					t.Fatalf("workspaces = %d, want 1", len(m.Workspaces))
				}
			}
		}
		if !found {
			t.Fatal("org missing from memberships")
		}
	})
}
