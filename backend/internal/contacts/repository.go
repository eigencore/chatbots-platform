package contacts

import (
	"context"
	"errors"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const contactColumns = `id, workspace_id, external_id, name, email, phone, primary_channel,
	status, consent, owner, tags, segments, last_seen_at, created_at, updated_at`

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

func (r Repository) List(ctx context.Context, workspaceID string) ([]Contact, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+contactColumns+`
		FROM contacts
		WHERE workspace_id = $1 AND status <> 'archived'
		ORDER BY updated_at DESC, name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	contacts := make([]Contact, 0)
	for rows.Next() {
		var contact Contact
		if err := scanContact(rows, &contact); err != nil {
			return nil, err
		}
		contacts = append(contacts, contact)
	}

	return contacts, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, contactID string) (Contact, error) {
	var contact Contact
	err := scanContact(r.pool.QueryRow(ctx, `
		SELECT `+contactColumns+`
		FROM contacts
		WHERE workspace_id = $1 AND id = $2 AND status <> 'archived'
	`, workspaceID, contactID), &contact)
	if err != nil {
		return Contact{}, err
	}
	return contact, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertContactRequest) (Contact, error) {
	contactID, err := id.New("contact")
	if err != nil {
		return Contact{}, err
	}

	req.applyDefaults()

	var contact Contact
	err = scanContact(r.pool.QueryRow(ctx, `
		INSERT INTO contacts (id, workspace_id, external_id, name, email, phone, primary_channel,
			status, consent, owner, tags, segments)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		RETURNING `+contactColumns+`
	`, contactID, workspaceID, req.ExternalID, req.Name, req.Email, req.Phone, req.PrimaryChannel,
		req.Status, req.Consent, req.Owner, req.Tags, req.Segments), &contact)
	if err != nil {
		return Contact{}, err
	}
	return contact, nil
}

// Update replaces the mutable fields wholesale (PATCH is full-replacement for
// this resource). Archived contacts are excluded from reads, so they report
// not found here too.
func (r Repository) Update(ctx context.Context, workspaceID string, contactID string, req UpsertContactRequest) (Contact, error) {
	req.applyDefaults()

	var contact Contact
	err := scanContact(r.pool.QueryRow(ctx, `
		UPDATE contacts
		SET external_id=$1, name=$2, email=$3, phone=$4, primary_channel=$5,
			status=$6, consent=$7, owner=$8, tags=$9, segments=$10, updated_at=NOW()
		WHERE workspace_id=$11 AND id=$12 AND status <> 'archived'
		RETURNING `+contactColumns+`
	`, req.ExternalID, req.Name, req.Email, req.Phone, req.PrimaryChannel,
		req.Status, req.Consent, req.Owner, req.Tags, req.Segments, workspaceID, contactID), &contact)
	if err != nil {
		return Contact{}, err
	}
	return contact, nil
}

// Delete soft-deletes by archiving and returns the archived contact.
// Archiving an already-archived id reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, contactID string) (Contact, error) {
	var contact Contact
	err := scanContact(r.pool.QueryRow(ctx, `
		UPDATE contacts SET status='archived', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'archived'
		RETURNING `+contactColumns+`
	`, workspaceID, contactID), &contact)
	if err != nil {
		return Contact{}, err
	}
	return contact, nil
}

type contactScanner interface {
	Scan(dest ...any) error
}

func scanContact(row contactScanner, contact *Contact) error {
	err := row.Scan(
		&contact.ID, &contact.WorkspaceID, &contact.ExternalID, &contact.Name, &contact.Email,
		&contact.Phone, &contact.PrimaryChannel, &contact.Status, &contact.Consent, &contact.Owner,
		&contact.Tags, &contact.Segments, &contact.LastSeenAt, &contact.CreatedAt, &contact.UpdatedAt,
	)
	if err != nil {
		return err
	}
	// Arrays are never null in responses.
	if contact.Tags == nil {
		contact.Tags = []string{}
	}
	if contact.Segments == nil {
		contact.Segments = []string{}
	}
	// Derived field: 0 until conversations exist.
	contact.ConversationCount = 0
	return nil
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

// IsUniqueViolation reports whether err is a Postgres unique violation, i.e.
// a duplicate non-empty externalId within the workspace (partial unique index
// on (workspace_id, external_id) WHERE external_id <> ”).
func IsUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (r *UpsertContactRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.PrimaryChannel == "" {
		r.PrimaryChannel = "api"
	}
	if r.Status == "" {
		r.Status = "active"
	}
	if r.Consent == "" {
		r.Consent = "unknown"
	}
	// nil slices would insert SQL NULL and violate NOT NULL.
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.Segments == nil {
		r.Segments = []string{}
	}
}
