package auth

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")

// ErrLastOwner guards org lockout: the last owner cannot be demoted/removed.
var ErrLastOwner = errors.New("an organization must keep at least one owner")

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

func NormalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

type Membership struct {
	ID         string      `json:"id"`
	Slug       string      `json:"slug"`
	Name       string      `json:"name"`
	Role       string      `json:"role"`
	Workspaces []Workspace `json:"workspaces"`
}

type Workspace struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organizationId"`
	Name           string    `json:"name"`
	Timezone       string    `json:"timezone"`
	CreatedAt      time.Time `json:"createdAt"`
}

type Organization struct {
	ID        string    `json:"id"`
	Slug      string    `json:"slug"`
	Name      string    `json:"name"`
	Status    string    `json:"status"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"createdAt"`
}

type Member struct {
	UserID    string    `json:"userId"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"createdAt"`
}

type Invitation struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organizationId"`
	Email          string    `json:"email"`
	Role           string    `json:"role"`
	ExpiresAt      time.Time `json:"expiresAt"`
	CreatedAt      time.Time `json:"createdAt"`
	Token          string    `json:"token,omitempty"`
}

// CountUsers backs the register bootstrap rule (first user = platform owner).
func (r Repository) CountUsers(ctx context.Context) (int, error) {
	var count int
	err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM users`).Scan(&count)
	return count, err
}

func (r Repository) UserByEmail(ctx context.Context, email string) (User, error) {
	var user User
	err := r.pool.QueryRow(ctx, `
		SELECT id, email, name, status, created_at FROM users WHERE email = $1
	`, NormalizeEmail(email)).Scan(&user.ID, &user.Email, &user.Name, &user.Status, &user.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

// CreateUser inserts a user plus its identity row in one transaction.
// passwordHash is nil for externally-provisioned users.
func (r Repository) CreateUser(ctx context.Context, email, name string, passwordHash *string, provider string) (User, error) {
	userID, err := id.New("user")
	if err != nil {
		return User{}, err
	}
	identityID, err := id.New("ident")
	if err != nil {
		return User{}, err
	}
	email = NormalizeEmail(email)

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)

	var user User
	err = tx.QueryRow(ctx, `
		INSERT INTO users (id, email, password_hash, name)
		VALUES ($1, $2, $3, $4)
		RETURNING id, email, name, status, created_at
	`, userID, email, passwordHash, name).Scan(&user.ID, &user.Email, &user.Name, &user.Status, &user.CreatedAt)
	if err != nil {
		return User{}, err
	}
	// For the local provider the subject is the user id (stable across email
	// changes); external providers store their own subject via LinkIdentity.
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_identities (id, user_id, provider, subject) VALUES ($1, $2, $3, $4)
	`, identityID, userID, provider, userID); err != nil {
		return User{}, err
	}
	return user, tx.Commit(ctx)
}

// CreateOrganization creates the org and adds the founding user as owner.
func (r Repository) CreateOrganization(ctx context.Context, name, ownerUserID string) (Organization, error) {
	orgID, err := id.New("org")
	if err != nil {
		return Organization{}, err
	}
	slug := id.Slug(name)
	if slug == "" {
		slug = orgID
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Organization{}, err
	}
	defer tx.Rollback(ctx)

	org := Organization{Role: "owner"}
	err = tx.QueryRow(ctx, `
		INSERT INTO organizations (id, slug, name) VALUES ($1, $2, $3)
		RETURNING id, slug, name, status, created_at
	`, orgID, slug, name).Scan(&org.ID, &org.Slug, &org.Name, &org.Status, &org.CreatedAt)
	if err != nil {
		return Organization{}, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO organization_members (org_id, user_id, role) VALUES ($1, $2, 'owner')
	`, orgID, ownerUserID); err != nil {
		return Organization{}, err
	}
	return org, tx.Commit(ctx)
}

// OrganizationsForUser lists the orgs the user belongs to with their role.
func (r Repository) OrganizationsForUser(ctx context.Context, userID string) ([]Organization, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT o.id, o.slug, o.name, o.status, m.role, o.created_at
		FROM organization_members m
		JOIN organizations o ON o.id = m.org_id
		WHERE m.user_id = $1
		ORDER BY o.created_at
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	orgs := make([]Organization, 0)
	for rows.Next() {
		var org Organization
		if err := rows.Scan(&org.ID, &org.Slug, &org.Name, &org.Status, &org.Role, &org.CreatedAt); err != nil {
			return nil, err
		}
		orgs = append(orgs, org)
	}
	return orgs, rows.Err()
}

// MembershipsForUser is OrganizationsForUser plus each org's workspaces —
// the payload of GET /auth/me.
func (r Repository) MembershipsForUser(ctx context.Context, userID string) ([]Membership, error) {
	orgs, err := r.OrganizationsForUser(ctx, userID)
	if err != nil {
		return nil, err
	}
	memberships := make([]Membership, 0, len(orgs))
	for _, org := range orgs {
		workspaces, err := r.WorkspacesForOrganization(ctx, org.ID)
		if err != nil {
			return nil, err
		}
		memberships = append(memberships, Membership{
			ID: org.ID, Slug: org.Slug, Name: org.Name, Role: org.Role, Workspaces: workspaces,
		})
	}
	return memberships, nil
}

func (r Repository) WorkspacesForOrganization(ctx context.Context, orgID string) ([]Workspace, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, organization_id, name, timezone, created_at
		FROM workspaces WHERE organization_id = $1 ORDER BY created_at
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	workspaces := make([]Workspace, 0)
	for rows.Next() {
		var ws Workspace
		if err := rows.Scan(&ws.ID, &ws.OrganizationID, &ws.Name, &ws.Timezone, &ws.CreatedAt); err != nil {
			return nil, err
		}
		workspaces = append(workspaces, ws)
	}
	return workspaces, rows.Err()
}

func (r Repository) CreateWorkspace(ctx context.Context, orgID, name, timezone string) (Workspace, error) {
	workspaceID, err := id.New("ws")
	if err != nil {
		return Workspace{}, err
	}
	if timezone == "" {
		timezone = "UTC"
	}
	var ws Workspace
	err = r.pool.QueryRow(ctx, `
		INSERT INTO workspaces (id, organization_id, name, timezone)
		VALUES ($1, $2, $3, $4)
		RETURNING id, organization_id, name, timezone, created_at
	`, workspaceID, orgID, name, timezone).Scan(&ws.ID, &ws.OrganizationID, &ws.Name, &ws.Timezone, &ws.CreatedAt)
	return ws, err
}

// RoleInOrganization returns the user's role in the org, or ErrNotFound.
func (r Repository) RoleInOrganization(ctx context.Context, orgID, userID string) (string, error) {
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT role FROM organization_members WHERE org_id = $1 AND user_id = $2
	`, orgID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return role, err
}

// RoleForWorkspace resolves the workspace's org and the user's role in it in
// one query — the hot path of the RBAC middleware.
func (r Repository) RoleForWorkspace(ctx context.Context, workspaceID, userID string) (orgID string, role string, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT w.organization_id, m.role
		FROM workspaces w
		JOIN organization_members m ON m.org_id = w.organization_id AND m.user_id = $2
		WHERE w.id = $1
	`, workspaceID, userID).Scan(&orgID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrNotFound
	}
	return orgID, role, err
}

func (r Repository) Members(ctx context.Context, orgID string) ([]Member, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT m.user_id, u.email, u.name, m.role, m.created_at
		FROM organization_members m
		JOIN users u ON u.id = m.user_id
		WHERE m.org_id = $1
		ORDER BY m.created_at
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	members := make([]Member, 0)
	for rows.Next() {
		var member Member
		if err := rows.Scan(&member.UserID, &member.Email, &member.Name, &member.Role, &member.CreatedAt); err != nil {
			return nil, err
		}
		members = append(members, member)
	}
	return members, rows.Err()
}

// UpdateMemberRole changes a member's role, refusing to demote the last owner.
func (r Repository) UpdateMemberRole(ctx context.Context, orgID, userID, role string) (Member, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Member{}, err
	}
	defer tx.Rollback(ctx)

	if role != "owner" {
		if err := ensureNotLastOwner(ctx, tx, orgID, userID); err != nil {
			return Member{}, err
		}
	}

	var member Member
	err = tx.QueryRow(ctx, `
		UPDATE organization_members m SET role = $3, updated_at = NOW()
		FROM users u
		WHERE m.org_id = $1 AND m.user_id = $2 AND u.id = m.user_id
		RETURNING m.user_id, u.email, u.name, m.role, m.created_at
	`, orgID, userID, role).Scan(&member.UserID, &member.Email, &member.Name, &member.Role, &member.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Member{}, ErrNotFound
	}
	if err != nil {
		return Member{}, err
	}
	return member, tx.Commit(ctx)
}

// RemoveMember deletes the membership (sessions stay; they just lose access),
// refusing to remove the last owner.
func (r Repository) RemoveMember(ctx context.Context, orgID, userID string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := ensureNotLastOwner(ctx, tx, orgID, userID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `
		DELETE FROM organization_members WHERE org_id = $1 AND user_id = $2
	`, orgID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return tx.Commit(ctx)
}

// ensureNotLastOwner locks the org's owner rows and fails if userID is the
// only owner left.
func ensureNotLastOwner(ctx context.Context, tx pgx.Tx, orgID, userID string) error {
	rows, err := tx.Query(ctx, `
		SELECT user_id FROM organization_members
		WHERE org_id = $1 AND role = 'owner' FOR UPDATE
	`, orgID)
	if err != nil {
		return err
	}
	defer rows.Close()

	owners := make([]string, 0, 2)
	for rows.Next() {
		var ownerID string
		if err := rows.Scan(&ownerID); err != nil {
			return err
		}
		owners = append(owners, ownerID)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(owners) == 1 && owners[0] == userID {
		return ErrLastOwner
	}
	return nil
}

const invitationTTL = 7 * 24 * time.Hour

// CreateInvitation stores the invitation and returns it with the raw token
// set — the only time the token is ever visible.
func (r Repository) CreateInvitation(ctx context.Context, orgID, email, role string) (Invitation, error) {
	raw, hash, err := NewSessionToken()
	if err != nil {
		return Invitation{}, err
	}
	invitationID, err := id.New("invite")
	if err != nil {
		return Invitation{}, err
	}
	inv := Invitation{Token: raw}
	err = r.pool.QueryRow(ctx, `
		INSERT INTO organization_invitations (id, org_id, email, role, token_hash, expires_at)
		VALUES ($1, $2, $3, $4, $5, NOW() + $6::interval)
		RETURNING id, org_id, email, role, expires_at, created_at
	`, invitationID, orgID, NormalizeEmail(email), role, hash, invitationTTL.String()).
		Scan(&inv.ID, &inv.OrganizationID, &inv.Email, &inv.Role, &inv.ExpiresAt, &inv.CreatedAt)
	return inv, err
}

// PendingInvitations lists open (unaccepted, unexpired) invitations. Tokens
// are never returned.
func (r Repository) PendingInvitations(ctx context.Context, orgID string) ([]Invitation, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, org_id, email, role, expires_at, created_at
		FROM organization_invitations
		WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > NOW()
		ORDER BY created_at DESC
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	invitations := make([]Invitation, 0)
	for rows.Next() {
		var inv Invitation
		if err := rows.Scan(&inv.ID, &inv.OrganizationID, &inv.Email, &inv.Role, &inv.ExpiresAt, &inv.CreatedAt); err != nil {
			return nil, err
		}
		invitations = append(invitations, inv)
	}
	return invitations, rows.Err()
}

// InvitationByToken returns the open invitation for a raw token.
func (r Repository) InvitationByToken(ctx context.Context, raw string) (Invitation, error) {
	var inv Invitation
	err := r.pool.QueryRow(ctx, `
		SELECT id, org_id, email, role, expires_at, created_at
		FROM organization_invitations
		WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > NOW()
	`, HashToken(raw)).Scan(&inv.ID, &inv.OrganizationID, &inv.Email, &inv.Role, &inv.ExpiresAt, &inv.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Invitation{}, ErrNotFound
	}
	return inv, err
}

// AcceptInvitation marks the invitation accepted and upserts the membership.
// The caller resolves/creates the user first.
func (r Repository) AcceptInvitation(ctx context.Context, invitationID, userID string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var orgID, role string
	err = tx.QueryRow(ctx, `
		UPDATE organization_invitations SET accepted_at = NOW()
		WHERE id = $1 AND accepted_at IS NULL AND expires_at > NOW()
		RETURNING org_id, role
	`, invitationID).Scan(&orgID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	// DO NOTHING, not DO UPDATE: accepting an invitation must never mutate an
	// existing member's role — a stale invite could otherwise demote the last
	// owner, bypassing the last-owner guard on the direct member-update path.
	if _, err := tx.Exec(ctx, `
		INSERT INTO organization_members (org_id, user_id, role) VALUES ($1, $2, $3)
		ON CONFLICT (org_id, user_id) DO NOTHING
	`, orgID, userID, role); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// IsUniqueViolation reports whether err is a Postgres duplicate-key error —
// used to map duplicate emails to friendly 409s.
func IsUniqueViolation(err error) bool {
	var pgErr interface{ SQLState() string }
	if errors.As(err, &pgErr) {
		return pgErr.SQLState() == "23505"
	}
	return false
}
