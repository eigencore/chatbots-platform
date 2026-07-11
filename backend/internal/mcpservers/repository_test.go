package mcpservers

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/mcpclient"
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
		if created.HeadersJson == nil || len(created.HeadersJson) != 0 {
			t.Fatalf("headersJson = %#v, want empty non-nil map", created.HeadersJson)
		}
		if created.TimeoutMs != 10000 {
			t.Fatalf("timeoutMs = %d, want default 10000", created.TimeoutMs)
		}
		if created.LastCheckedAt != nil {
			t.Fatalf("lastCheckedAt = %v, want nil", created.LastCheckedAt)
		}
	})

	t.Run("create persists headers and timeout", func(t *testing.T) {
		server, err := repo.Create(ctx, ws, UpsertMcpServerRequest{
			Name:        "Configured MCP",
			Endpoint:    "https://mcp.example.com/configured",
			HeadersJson: map[string]string{"X-Env": "prod", "X-Token": "{{secrets.API_KEY}}"},
			TimeoutMs:   2500,
		})
		if err != nil {
			t.Fatalf("Create() error = %v", err)
		}
		if server.TimeoutMs != 2500 {
			t.Fatalf("timeoutMs = %d, want 2500", server.TimeoutMs)
		}
		if server.HeadersJson["X-Env"] != "prod" || server.HeadersJson["X-Token"] != "{{secrets.API_KEY}}" {
			t.Fatalf("headersJson = %#v, want configured headers back", server.HeadersJson)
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

func TestUpsertRequestValidate(t *testing.T) {
	tests := []struct {
		name    string
		req     UpsertMcpServerRequest
		wantErr string
	}{
		{name: "http is valid", req: UpsertMcpServerRequest{Transport: "http", TimeoutMs: 1000}},
		{name: "sse is valid", req: UpsertMcpServerRequest{Transport: "sse", TimeoutMs: 1000}},
		{name: "stdio is rejected explicitly", req: UpsertMcpServerRequest{Transport: "stdio", TimeoutMs: 1000}, wantErr: "stdio"},
		{name: "unknown transport is rejected", req: UpsertMcpServerRequest{Transport: "grpc", TimeoutMs: 1000}, wantErr: "unsupported transport"},
		{name: "non-positive timeout is rejected", req: UpsertMcpServerRequest{Transport: "http", TimeoutMs: -5}, wantErr: "timeoutMs"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := tt.req.Validate()
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("Validate() error = %v, want nil", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("Validate() error = %v, want message containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestMarkChecked(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	repo := NewRepository(pool)
	ctx := context.Background()

	server, err := repo.Create(ctx, ws, UpsertMcpServerRequest{Name: "Checked MCP", Endpoint: "https://mcp.example.com"})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	t.Run("healthy sets check and heartbeat", func(t *testing.T) {
		if err := repo.MarkChecked(ctx, server.ID, "healthy"); err != nil {
			t.Fatalf("MarkChecked() error = %v", err)
		}
		got, err := repo.Get(ctx, ws, server.ID)
		if err != nil {
			t.Fatalf("Get() error = %v", err)
		}
		if got.Status != "healthy" {
			t.Fatalf("status = %q, want healthy", got.Status)
		}
		if got.LastCheckedAt == nil || got.LastHeartbeatAt == nil {
			t.Fatalf("lastCheckedAt = %v, lastHeartbeatAt = %v, want both set", got.LastCheckedAt, got.LastHeartbeatAt)
		}
	})

	t.Run("degraded sets check but not heartbeat", func(t *testing.T) {
		var previousHeartbeat = mustGet(t, repo, ctx, ws, server.ID).LastHeartbeatAt
		if err := repo.MarkChecked(ctx, server.ID, "degraded"); err != nil {
			t.Fatalf("MarkChecked() error = %v", err)
		}
		got := mustGet(t, repo, ctx, ws, server.ID)
		if got.Status != "degraded" {
			t.Fatalf("status = %q, want degraded", got.Status)
		}
		if got.LastCheckedAt == nil {
			t.Fatalf("lastCheckedAt = nil, want set")
		}
		if got.LastHeartbeatAt == nil || previousHeartbeat == nil || !got.LastHeartbeatAt.Equal(*previousHeartbeat) {
			t.Fatalf("lastHeartbeatAt changed on degraded check: %v -> %v", previousHeartbeat, got.LastHeartbeatAt)
		}
	})
}

func mustGet(t *testing.T, repo Repository, ctx context.Context, ws, serverID string) McpServer {
	t.Helper()
	server, err := repo.Get(ctx, ws, serverID)
	if err != nil {
		t.Fatalf("Get() error = %v", err)
	}
	return server
}

func TestDiscoverUpsert(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	repo := NewRepository(pool)
	ctx := context.Background()

	server, err := repo.Create(ctx, ws, UpsertMcpServerRequest{
		Name:      "Remote Tools",
		Endpoint:  "https://mcp.example.com/tools",
		TimeoutMs: 7000,
	})
	if err != nil {
		t.Fatalf("Create() error = %v", err)
	}

	schemaAdder := json.RawMessage(`{"type":"object","properties":{"a":{"type":"integer"},"b":{"type":"integer"}}}`)
	schemaEcho := json.RawMessage(`{"type":"object","properties":{"text":{"type":"string"}}}`)
	adder := mcpclient.RemoteTool{Name: "adder", Description: "adds two integers", InputSchema: schemaAdder}
	echo := mcpclient.RemoteTool{Name: "echo", Description: "echoes text", InputSchema: schemaEcho}

	versionCount := func(t *testing.T, slug string) int {
		t.Helper()
		var count int
		err := pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM tool_versions tv
			JOIN tools t ON t.id = tv.tool_id
			WHERE t.workspace_id = $1 AND t.slug = $2
		`, ws, slug).Scan(&count)
		if err != nil {
			t.Fatalf("count versions of %q: %v", slug, err)
		}
		return count
	}
	toolStatus := func(t *testing.T, slug string) string {
		t.Helper()
		var status string
		err := pool.QueryRow(ctx, `
			SELECT status FROM tools WHERE workspace_id = $1 AND slug = $2
		`, ws, slug).Scan(&status)
		if err != nil {
			t.Fatalf("load status of %q: %v", slug, err)
		}
		return status
	}

	t.Run("fresh discover creates tools and versions", func(t *testing.T) {
		created, updated, disabled, results, err := repo.DiscoverUpsert(ctx, ws, server, []mcpclient.RemoteTool{adder, echo})
		if err != nil {
			t.Fatalf("DiscoverUpsert() error = %v", err)
		}
		if created != 2 || updated != 0 || disabled != 0 {
			t.Fatalf("counts = (%d, %d, %d), want (2, 0, 0)", created, updated, disabled)
		}
		if len(results) != 2 {
			t.Fatalf("results = %d entries, want 2", len(results))
		}
		if results[0].Slug != "mcp-remote-tools-adder" || results[0].Status != "enabled" || results[0].RemoteToolName != "adder" {
			t.Fatalf("results[0] = %+v", results[0])
		}

		var name, owner, status string
		var invocationType string
		var configJSON []byte
		var timeoutMs, version int
		err = pool.QueryRow(ctx, `
			SELECT t.name, t.owner, t.status, tv.invocation_type, tv.invocation_config_json, tv.timeout_ms, tv.version
			FROM tools t
			JOIN tool_versions tv ON tv.tool_id = t.id
			WHERE t.workspace_id = $1 AND t.slug = 'mcp-remote-tools-adder'
		`, ws).Scan(&name, &owner, &status, &invocationType, &configJSON, &timeoutMs, &version)
		if err != nil {
			t.Fatalf("load created tool: %v", err)
		}
		if name != "adder" || owner != "mcp-discovery" || status != "enabled" {
			t.Fatalf("tool = (%q, %q, %q), want (adder, mcp-discovery, enabled)", name, owner, status)
		}
		if invocationType != "mcp" || timeoutMs != 7000 || version != 1 {
			t.Fatalf("version = (%q, %d, %d), want (mcp, 7000, 1)", invocationType, timeoutMs, version)
		}
		var config map[string]string
		if err := json.Unmarshal(configJSON, &config); err != nil {
			t.Fatalf("invocation config is not valid JSON: %v", err)
		}
		if config["serverId"] != server.ID || config["remoteToolName"] != "adder" {
			t.Fatalf("invocation config = %#v", config)
		}
	})

	t.Run("re-discover with unchanged schema adds no version", func(t *testing.T) {
		created, updated, disabled, _, err := repo.DiscoverUpsert(ctx, ws, server, []mcpclient.RemoteTool{adder, echo})
		if err != nil {
			t.Fatalf("DiscoverUpsert() error = %v", err)
		}
		if created != 0 || updated != 0 || disabled != 0 {
			t.Fatalf("counts = (%d, %d, %d), want (0, 0, 0)", created, updated, disabled)
		}
		if count := versionCount(t, "mcp-remote-tools-adder"); count != 1 {
			t.Fatalf("adder has %d versions, want 1", count)
		}
	})

	t.Run("changed schema bumps the version", func(t *testing.T) {
		changed := adder
		changed.InputSchema = json.RawMessage(`{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}}}`)
		created, updated, disabled, _, err := repo.DiscoverUpsert(ctx, ws, server, []mcpclient.RemoteTool{changed, echo})
		if err != nil {
			t.Fatalf("DiscoverUpsert() error = %v", err)
		}
		if created != 0 || updated != 1 || disabled != 0 {
			t.Fatalf("counts = (%d, %d, %d), want (0, 1, 0)", created, updated, disabled)
		}
		if count := versionCount(t, "mcp-remote-tools-adder"); count != 2 {
			t.Fatalf("adder has %d versions, want 2 after schema change", count)
		}
		var maxVersion int
		if err := pool.QueryRow(ctx, `
			SELECT MAX(tv.version) FROM tool_versions tv
			JOIN tools t ON t.id = tv.tool_id
			WHERE t.workspace_id = $1 AND t.slug = 'mcp-remote-tools-adder'
		`, ws).Scan(&maxVersion); err != nil {
			t.Fatalf("load max version: %v", err)
		}
		if maxVersion != 2 {
			t.Fatalf("max version = %d, want 2", maxVersion)
		}
	})

	t.Run("removed remote tool is disabled", func(t *testing.T) {
		created, updated, disabled, results, err := repo.DiscoverUpsert(ctx, ws, server, []mcpclient.RemoteTool{echo})
		if err != nil {
			t.Fatalf("DiscoverUpsert() error = %v", err)
		}
		if created != 0 || updated != 0 || disabled != 1 {
			t.Fatalf("counts = (%d, %d, %d), want (0, 0, 1)", created, updated, disabled)
		}
		if status := toolStatus(t, "mcp-remote-tools-adder"); status != "disabled" {
			t.Fatalf("adder status = %q, want disabled", status)
		}
		foundDisabled := false
		for _, result := range results {
			if result.Slug == "mcp-remote-tools-adder" && result.Status == "disabled" && result.RemoteToolName == "adder" {
				foundDisabled = true
			}
		}
		if !foundDisabled {
			t.Fatalf("results do not report the disabled tool: %+v", results)
		}
	})

	t.Run("tool count reflects enabled mcp tools only", func(t *testing.T) {
		got := mustGet(t, repo, ctx, ws, server.ID)
		if got.ToolCount != 1 {
			t.Fatalf("toolCount = %d, want 1 (adder disabled, echo enabled)", got.ToolCount)
		}
	})

	t.Run("re-appearing tool is re-enabled without a new version", func(t *testing.T) {
		changed := adder
		changed.InputSchema = json.RawMessage(`{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}}}`)
		created, updated, disabled, _, err := repo.DiscoverUpsert(ctx, ws, server, []mcpclient.RemoteTool{changed, echo})
		if err != nil {
			t.Fatalf("DiscoverUpsert() error = %v", err)
		}
		if created != 0 || updated != 1 || disabled != 0 {
			t.Fatalf("counts = (%d, %d, %d), want (0, 1, 0)", created, updated, disabled)
		}
		if status := toolStatus(t, "mcp-remote-tools-adder"); status != "enabled" {
			t.Fatalf("adder status = %q, want enabled after re-discovery", status)
		}
		if count := versionCount(t, "mcp-remote-tools-adder"); count != 2 {
			t.Fatalf("adder has %d versions, want 2 (re-enable is not a schema change)", count)
		}
		got := mustGet(t, repo, ctx, ws, server.ID)
		if got.ToolCount != 2 {
			t.Fatalf("toolCount = %d, want 2 after re-enable", got.ToolCount)
		}
	})
}
