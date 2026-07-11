package mcpclient

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Invoker executes catalog tools of invocation_type "mcp": it loads the
// referenced mcp_servers row and delegates the call to the MCP client. It
// satisfies toolexec.MCPInvoker.
type Invoker struct {
	pool   *pgxpool.Pool
	client *Client
}

func NewInvoker(pool *pgxpool.Pool, client *Client) *Invoker {
	return &Invoker{pool: pool, client: client}
}

func (i *Invoker) CallServerTool(ctx context.Context, workspaceID, serverID, toolName string, args map[string]any) (any, error) {
	var spec ServerSpec
	var status string
	err := i.pool.QueryRow(ctx, `
		SELECT id, endpoint, transport, headers_json, secret_ref, auth_mode, timeout_ms, status
		FROM mcp_servers
		WHERE workspace_id = $1 AND id = $2
	`, workspaceID, serverID).Scan(
		&spec.ID, &spec.Endpoint, &spec.Transport, &spec.Headers,
		&spec.SecretRef, &spec.AuthMode, &spec.TimeoutMs, &status,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("mcp server %q was not found in this workspace", serverID)
	}
	if err != nil {
		return nil, fmt.Errorf("load mcp server %q: %w", serverID, err)
	}
	if status == "offline" {
		return nil, fmt.Errorf("mcp server %q is offline and cannot execute tools", serverID)
	}

	return i.client.CallTool(ctx, spec, toolName, args)
}
