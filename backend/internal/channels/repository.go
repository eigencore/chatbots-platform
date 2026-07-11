package channels

import (
	"context"
	"errors"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const channelColumns = `id, workspace_id, slug, name, description, provider, status, agent_id,
	inbox, owner, tags, config_json, secret_ref, last_event_at, created_at, updated_at`

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

// List returns every channel in the workspace, including disabled ones:
// channels are configuration, soft-delete only stops event intake.
func (r Repository) List(ctx context.Context, workspaceID string) ([]Channel, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+channelColumns+`
		FROM channels
		WHERE workspace_id = $1
		ORDER BY updated_at DESC, name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	channels := make([]Channel, 0)
	for rows.Next() {
		var channel Channel
		if err := scanChannel(rows, &channel); err != nil {
			return nil, err
		}
		channels = append(channels, channel)
	}

	return channels, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, channelID string) (Channel, error) {
	var channel Channel
	err := scanChannel(r.pool.QueryRow(ctx, `
		SELECT `+channelColumns+`
		FROM channels
		WHERE workspace_id = $1 AND id = $2
	`, workspaceID, channelID), &channel)
	if err != nil {
		return Channel{}, err
	}
	return channel, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertChannelRequest) (Channel, error) {
	channelID, err := id.New("channel")
	if err != nil {
		return Channel{}, err
	}

	req.applyDefaults()

	var channel Channel
	err = scanChannel(r.pool.QueryRow(ctx, `
		INSERT INTO channels (id, workspace_id, slug, name, description, provider, status,
			agent_id, inbox, owner, tags, config_json, secret_ref)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULLIF($13, ''))
		RETURNING `+channelColumns+`
	`, channelID, workspaceID, req.Slug, req.Name, req.Description, req.Provider, req.Status,
		req.AgentID, req.Inbox, req.Owner, req.Tags, req.ConfigJSON, req.SecretRef), &channel)
	if err != nil {
		return Channel{}, err
	}
	return channel, nil
}

// Update replaces every mutable field (slug is immutable).
func (r Repository) Update(ctx context.Context, workspaceID string, channelID string, req UpsertChannelRequest) (Channel, error) {
	req.applyDefaults()

	var channel Channel
	err := scanChannel(r.pool.QueryRow(ctx, `
		UPDATE channels
		SET name=$1, description=$2, provider=$3, status=$4, agent_id=$5, inbox=$6, owner=$7,
			tags=$8, config_json=$9, secret_ref=NULLIF($10, ''), updated_at=NOW()
		WHERE workspace_id=$11 AND id=$12
		RETURNING `+channelColumns+`
	`, req.Name, req.Description, req.Provider, req.Status, req.AgentID, req.Inbox, req.Owner,
		req.Tags, req.ConfigJSON, req.SecretRef, workspaceID, channelID), &channel)
	if err != nil {
		return Channel{}, err
	}
	return channel, nil
}

// Delete soft-deletes by disabling. Disabled channels stay visible in
// List/Get, so disabling an already-disabled id reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, channelID string) (Channel, error) {
	var channel Channel
	err := scanChannel(r.pool.QueryRow(ctx, `
		UPDATE channels SET status='disabled', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'disabled'
		RETURNING `+channelColumns+`
	`, workspaceID, channelID), &channel)
	if err != nil {
		return Channel{}, err
	}
	return channel, nil
}

type channelScanner interface {
	Scan(dest ...any) error
}

func scanChannel(row channelScanner, channel *Channel) error {
	err := row.Scan(
		&channel.ID, &channel.WorkspaceID, &channel.Slug, &channel.Name, &channel.Description,
		&channel.Provider, &channel.Status, &channel.AgentID, &channel.Inbox, &channel.Owner,
		&channel.Tags, &channel.ConfigJSON, &channel.SecretRef, &channel.LastEventAt,
		&channel.CreatedAt, &channel.UpdatedAt,
	)
	if err != nil {
		return err
	}
	if channel.Tags == nil {
		channel.Tags = []string{}
	}
	channel.WebhookURL = webhookURL(channel.ID)
	channel.EventCount24h = 0 // no channel events table yet
	return nil
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}
