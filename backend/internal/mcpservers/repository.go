package mcpservers

import (
	"context"
	"errors"
	"fmt"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

// List returns servers in every status: "offline" is a visible state, not a
// hidden archive.
func (r Repository) List(ctx context.Context, workspaceID string) ([]McpServer, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, workspace_id, slug, name, description, endpoint, transport, auth_mode,
			secret_ref, status, owner, tags, agent_ids, last_heartbeat_at, created_at, updated_at
		FROM mcp_servers
		WHERE workspace_id = $1
		ORDER BY updated_at DESC, name ASC
	`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	servers := make([]McpServer, 0)
	for rows.Next() {
		var server McpServer
		if err := scanServer(rows, &server); err != nil {
			return nil, err
		}
		servers = append(servers, server)
	}

	return servers, rows.Err()
}

func (r Repository) Get(ctx context.Context, workspaceID string, serverID string) (McpServer, error) {
	row := r.pool.QueryRow(ctx, `
		SELECT id, workspace_id, slug, name, description, endpoint, transport, auth_mode,
			secret_ref, status, owner, tags, agent_ids, last_heartbeat_at, created_at, updated_at
		FROM mcp_servers
		WHERE workspace_id = $1 AND id = $2
	`, workspaceID, serverID)

	var server McpServer
	if err := scanServer(row, &server); err != nil {
		return McpServer{}, err
	}
	return server, nil
}

func (r Repository) Create(ctx context.Context, workspaceID string, req UpsertMcpServerRequest) (McpServer, error) {
	serverID, err := id.New("mcpsrv")
	if err != nil {
		return McpServer{}, err
	}

	req.applyDefaults()

	_, err = r.pool.Exec(ctx, `
		INSERT INTO mcp_servers (
			id, workspace_id, slug, name, description, endpoint, transport, auth_mode,
			secret_ref, status, owner, tags, agent_ids
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULLIF($9, ''), $10, $11, $12, $13)
	`, serverID, workspaceID, req.Slug, req.Name, req.Description, req.Endpoint, req.Transport,
		req.AuthMode, req.SecretRef, req.Status, req.Owner, req.Tags, req.AgentIDs)
	if err != nil {
		return McpServer{}, err
	}

	server, err := r.Get(ctx, workspaceID, serverID)
	if err != nil {
		return McpServer{}, fmt.Errorf("created mcp server was not found: %w", err)
	}
	return server, nil
}

// Update replaces every mutable field (slug is immutable after create).
func (r Repository) Update(ctx context.Context, workspaceID string, serverID string, req UpsertMcpServerRequest) (McpServer, error) {
	req.applyDefaults()

	tag, err := r.pool.Exec(ctx, `
		UPDATE mcp_servers SET name=$1, description=$2, endpoint=$3, transport=$4, auth_mode=$5,
			secret_ref=NULLIF($6, ''), status=$7, owner=$8, tags=$9, agent_ids=$10, updated_at=NOW()
		WHERE workspace_id=$11 AND id=$12
	`, req.Name, req.Description, req.Endpoint, req.Transport, req.AuthMode,
		req.SecretRef, req.Status, req.Owner, req.Tags, req.AgentIDs, workspaceID, serverID)
	if err != nil {
		return McpServer{}, err
	}
	if tag.RowsAffected() == 0 {
		return McpServer{}, pgx.ErrNoRows
	}

	server, err := r.Get(ctx, workspaceID, serverID)
	if err != nil {
		return McpServer{}, fmt.Errorf("updated mcp server was not found: %w", err)
	}
	return server, nil
}

// Delete soft-deletes by marking the server offline and returns its name for
// auditing. Deleting an already-offline server reports not found.
func (r Repository) Delete(ctx context.Context, workspaceID string, serverID string) (string, error) {
	var name string
	err := r.pool.QueryRow(ctx, `
		UPDATE mcp_servers SET status='offline', updated_at=NOW()
		WHERE workspace_id=$1 AND id=$2 AND status <> 'offline'
		RETURNING name
	`, workspaceID, serverID).Scan(&name)
	if err != nil {
		return "", err
	}
	return name, nil
}

type serverScanner interface {
	Scan(dest ...any) error
}

func scanServer(row serverScanner, server *McpServer) error {
	err := row.Scan(
		&server.ID, &server.WorkspaceID, &server.Slug, &server.Name, &server.Description,
		&server.Endpoint, &server.Transport, &server.AuthMode, &server.SecretRef, &server.Status,
		&server.Owner, &server.Tags, &server.AgentIDs, &server.LastHeartbeatAt,
		&server.CreatedAt, &server.UpdatedAt,
	)
	if err != nil {
		return err
	}
	// Arrays are never null in responses.
	if server.Tags == nil {
		server.Tags = []string{}
	}
	if server.AgentIDs == nil {
		server.AgentIDs = []string{}
	}
	// ToolCount stays 0 until tool discovery lands.
	return nil
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}
