package mcpservers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/mcpclient"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) Repository {
	return Repository{pool: pool}
}

// serverColumns is the shared select list; tool_count is the number of
// enabled catalog tools whose latest version proxies this server.
const serverColumns = `
	id, workspace_id, slug, name, description, endpoint, transport, headers_json, timeout_ms,
	auth_mode, secret_ref, status, owner, tags, agent_ids,
	(
		SELECT COUNT(*)
		FROM tools t
		JOIN tool_versions tv ON tv.tool_id = t.id
			AND tv.version = (SELECT MAX(version) FROM tool_versions WHERE tool_id = t.id)
		WHERE tv.invocation_type = 'mcp'
			AND tv.invocation_config_json->>'serverId' = mcp_servers.id
			AND t.status = 'enabled'
	) AS tool_count,
	last_heartbeat_at, last_checked_at, created_at, updated_at`

// List returns servers in every status: "offline" is a visible state, not a
// hidden archive.
func (r Repository) List(ctx context.Context, workspaceID string) ([]McpServer, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+serverColumns+`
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
		SELECT `+serverColumns+`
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
			id, workspace_id, slug, name, description, endpoint, transport, headers_json, timeout_ms,
			auth_mode, secret_ref, status, owner, tags, agent_ids
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULLIF($11, ''), $12, $13, $14, $15)
	`, serverID, workspaceID, req.Slug, req.Name, req.Description, req.Endpoint, req.Transport,
		req.HeadersJson, req.TimeoutMs, req.AuthMode, req.SecretRef, req.Status, req.Owner,
		req.Tags, req.AgentIDs)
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
		UPDATE mcp_servers SET name=$1, description=$2, endpoint=$3, transport=$4, headers_json=$5,
			timeout_ms=$6, auth_mode=$7, secret_ref=NULLIF($8, ''), status=$9, owner=$10,
			tags=$11, agent_ids=$12, updated_at=NOW()
		WHERE workspace_id=$13 AND id=$14
	`, req.Name, req.Description, req.Endpoint, req.Transport, req.HeadersJson, req.TimeoutMs,
		req.AuthMode, req.SecretRef, req.Status, req.Owner, req.Tags, req.AgentIDs, workspaceID, serverID)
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
		&server.Endpoint, &server.Transport, &server.HeadersJson, &server.TimeoutMs,
		&server.AuthMode, &server.SecretRef, &server.Status,
		&server.Owner, &server.Tags, &server.AgentIDs, &server.ToolCount,
		&server.LastHeartbeatAt, &server.LastCheckedAt, &server.CreatedAt, &server.UpdatedAt,
	)
	if err != nil {
		return err
	}
	// Arrays and objects are never null in responses.
	if server.Tags == nil {
		server.Tags = []string{}
	}
	if server.AgentIDs == nil {
		server.AgentIDs = []string{}
	}
	if server.HeadersJson == nil {
		server.HeadersJson = map[string]string{}
	}
	return nil
}

func IsNotFound(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}

// MarkChecked records the outcome of a connectivity check (test/discover).
// A healthy check doubles as a heartbeat.
func (r Repository) MarkChecked(ctx context.Context, serverID string, status string) error {
	if status == "healthy" {
		_, err := r.pool.Exec(ctx, `
			UPDATE mcp_servers SET status=$1, last_checked_at=NOW(), last_heartbeat_at=NOW()
			WHERE id=$2
		`, status, serverID)
		return err
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE mcp_servers SET status=$1, last_checked_at=NOW()
		WHERE id=$2
	`, status, serverID)
	return err
}

// DiscoveredTool is one row of the McpDiscoverResult tools list.
type DiscoveredTool struct {
	ToolID         string `json:"toolId"`
	Slug           string `json:"slug"`
	RemoteToolName string `json:"remoteToolName"`
	Status         string `json:"status"`
}

// DiscoverUpsert syncs the tool catalog with a server's tools/list response
// (docs/api-contracts.md "MCP servers"): one catalog tool per remote tool,
// new versions on schema/config changes, and tools whose remote counterpart
// disappeared are disabled. The whole sync runs in one transaction.
func (r Repository) DiscoverUpsert(ctx context.Context, workspaceID string, server McpServer, remoteTools []mcpclient.RemoteTool) (created, updated, disabled int, results []DiscoveredTool, err error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, 0, 0, nil, fmt.Errorf("begin discover transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	results = make([]DiscoveredTool, 0, len(remoteTools))
	discoveredSlugs := make([]string, 0, len(remoteTools))

	for _, remote := range remoteTools {
		slug := "mcp-" + server.Slug + "-" + id.Slug(remote.Name)
		discoveredSlugs = append(discoveredSlugs, slug)

		config, err := json.Marshal(map[string]string{"serverId": server.ID, "remoteToolName": remote.Name})
		if err != nil {
			return 0, 0, 0, nil, fmt.Errorf("marshal invocation config for %q: %w", remote.Name, err)
		}
		schema := remote.InputSchema
		if len(schema) == 0 {
			schema = json.RawMessage(`{}`)
		}

		var toolID, status string
		err = tx.QueryRow(ctx, `
			SELECT id, status FROM tools WHERE workspace_id = $1 AND slug = $2
		`, workspaceID, slug).Scan(&toolID, &status)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			toolID, err = r.insertDiscoveredTool(ctx, tx, workspaceID, slug, remote, server.TimeoutMs, config, schema)
			if err != nil {
				return 0, 0, 0, nil, err
			}
			created++
		case err != nil:
			return 0, 0, 0, nil, fmt.Errorf("look up tool %q: %w", slug, err)
		default:
			changed, err := r.upsertDiscoveredVersion(ctx, tx, toolID, server.TimeoutMs, config, schema)
			if err != nil {
				return 0, 0, 0, nil, err
			}
			reEnabled := false
			if status == "disabled" {
				if _, err := tx.Exec(ctx, `
					UPDATE tools SET status='enabled', updated_at=NOW() WHERE id=$1
				`, toolID); err != nil {
					return 0, 0, 0, nil, fmt.Errorf("re-enable tool %q: %w", slug, err)
				}
				reEnabled = true
			}
			if changed || reEnabled {
				updated++
			}
		}
		results = append(results, DiscoveredTool{
			ToolID: toolID, Slug: slug, RemoteToolName: remote.Name, Status: "enabled",
		})
	}

	// Disable enabled mcp tools of this server whose remote tool disappeared.
	rows, err := tx.Query(ctx, `
		SELECT t.id, t.slug, tv.invocation_config_json->>'remoteToolName'
		FROM tools t
		JOIN tool_versions tv ON tv.tool_id = t.id
			AND tv.version = (SELECT MAX(version) FROM tool_versions WHERE tool_id = t.id)
		WHERE t.workspace_id = $1
			AND t.status = 'enabled'
			AND tv.invocation_type = 'mcp'
			AND tv.invocation_config_json->>'serverId' = $2
			AND NOT (t.slug = ANY($3))
	`, workspaceID, server.ID, discoveredSlugs)
	if err != nil {
		return 0, 0, 0, nil, fmt.Errorf("find disappeared tools: %w", err)
	}
	type staleTool struct {
		id, slug, remoteName string
	}
	stale := make([]staleTool, 0)
	for rows.Next() {
		var tool staleTool
		var remoteName *string
		if err := rows.Scan(&tool.id, &tool.slug, &remoteName); err != nil {
			rows.Close()
			return 0, 0, 0, nil, fmt.Errorf("scan disappeared tool: %w", err)
		}
		if remoteName != nil {
			tool.remoteName = *remoteName
		}
		stale = append(stale, tool)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, 0, nil, fmt.Errorf("iterate disappeared tools: %w", err)
	}
	for _, tool := range stale {
		if _, err := tx.Exec(ctx, `
			UPDATE tools SET status='disabled', updated_at=NOW() WHERE id=$1
		`, tool.id); err != nil {
			return 0, 0, 0, nil, fmt.Errorf("disable tool %q: %w", tool.slug, err)
		}
		disabled++
		results = append(results, DiscoveredTool{
			ToolID: tool.id, Slug: tool.slug, RemoteToolName: tool.remoteName, Status: "disabled",
		})
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, 0, 0, nil, fmt.Errorf("commit discover transaction: %w", err)
	}
	return created, updated, disabled, results, nil
}

func (r Repository) insertDiscoveredTool(ctx context.Context, tx pgx.Tx, workspaceID, slug string, remote mcpclient.RemoteTool, timeoutMs int, config, schema json.RawMessage) (string, error) {
	toolID, err := id.New("tool")
	if err != nil {
		return "", err
	}
	versionID, err := id.New("toolver")
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO tools (id, workspace_id, slug, name, description, status, owner, tags)
		VALUES ($1, $2, $3, $4, $5, 'enabled', 'mcp-discovery', '{}')
	`, toolID, workspaceID, slug, remote.Name, remote.Description); err != nil {
		return "", fmt.Errorf("insert tool %q: %w", slug, err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO tool_versions (id, tool_id, version, input_schema_json, invocation_type, invocation_config_json, timeout_ms)
		VALUES ($1, $2, 1, $3, 'mcp', $4, $5)
	`, versionID, toolID, schema, config, timeoutMs); err != nil {
		return "", fmt.Errorf("insert tool version for %q: %w", slug, err)
	}
	return toolID, nil
}

// upsertDiscoveredVersion inserts a new tool version when the remote schema
// or invocation config differ from the latest one. Reports whether a new
// version was created.
func (r Repository) upsertDiscoveredVersion(ctx context.Context, tx pgx.Tx, toolID string, timeoutMs int, config, schema json.RawMessage) (bool, error) {
	var latestVersion int
	var latestSchema, latestConfig []byte
	err := tx.QueryRow(ctx, `
		SELECT version, input_schema_json, invocation_config_json
		FROM tool_versions
		WHERE tool_id = $1
		ORDER BY version DESC
		LIMIT 1
	`, toolID).Scan(&latestVersion, &latestSchema, &latestConfig)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, fmt.Errorf("load latest version of tool %q: %w", toolID, err)
	}
	if err == nil && jsonEqual(latestSchema, schema) && jsonEqual(latestConfig, config) {
		return false, nil
	}

	versionID, err := id.New("toolver")
	if err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO tool_versions (id, tool_id, version, input_schema_json, invocation_type, invocation_config_json, timeout_ms)
		VALUES ($1, $2, $3, $4, 'mcp', $5, $6)
	`, versionID, toolID, latestVersion+1, schema, config, timeoutMs); err != nil {
		return false, fmt.Errorf("insert new version of tool %q: %w", toolID, err)
	}
	return true, nil
}

// jsonEqual compares two JSON documents structurally, ignoring key order and
// formatting differences between remote payloads and Postgres JSONB output.
func jsonEqual(a, b []byte) bool {
	var av, bv any
	if err := json.Unmarshal(a, &av); err != nil {
		return false
	}
	if err := json.Unmarshal(b, &bv); err != nil {
		return false
	}
	return reflect.DeepEqual(av, bv)
}
