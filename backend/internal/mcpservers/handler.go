package mcpservers

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
	"github.com/aleon/chatbots-platform/backend/internal/mcpclient"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
	client      *mcpclient.Client
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string, client *mcpclient.Client) Handler {
	return Handler{pool: pool, workspaceID: workspaceID, client: client}
}

func (h Handler) List(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	servers, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list mcp servers", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list mcp servers")
		return
	}

	apijson.Write(w, http.StatusOK, servers)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertMcpServerRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" || strings.TrimSpace(req.Endpoint) == "" {
		apijson.Error(w, http.StatusBadRequest, "name and endpoint are required")
		return
	}
	req.applyDefaults()
	if err := req.Validate(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}

	server, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create mcp server")
		return
	}

	h.recordAudit(r, "created", server.ID, server.Name, nil)
	apijson.Write(w, http.StatusCreated, server)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	server, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "mcp server not found")
			return
		}
		slog.Error("failed to get mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get mcp server")
		return
	}

	apijson.Write(w, http.StatusOK, server)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertMcpServerRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" || strings.TrimSpace(req.Endpoint) == "" {
		apijson.Error(w, http.StatusBadRequest, "name and endpoint are required")
		return
	}
	req.applyDefaults()
	if err := req.Validate(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}

	server, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "mcp server not found")
			return
		}
		slog.Error("failed to update mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update mcp server")
		return
	}

	h.recordAudit(r, "updated", server.ID, server.Name, nil)
	apijson.Write(w, http.StatusOK, server)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	serverID := r.PathValue("id")
	name, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), serverID)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "mcp server not found")
			return
		}
		slog.Error("failed to delete mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete mcp server")
		return
	}

	h.recordAudit(r, "deleted", serverID, name, nil)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "offline"})
}

// McpTestResult is the wire shape of POST /mcp-servers/{id}/test
// (docs/api-contracts.md "MCP servers").
type McpTestResult struct {
	OK         bool           `json:"ok"`
	Status     string         `json:"status"`
	LatencyMs  int            `json:"latencyMs"`
	ServerInfo *McpServerInfo `json:"serverInfo"`
	Error      *string        `json:"error"`
}

type McpServerInfo struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// McpDiscoverResult is the wire shape of POST /mcp-servers/{id}/discover.
type McpDiscoverResult struct {
	Discovered int              `json:"discovered"`
	Created    int              `json:"created"`
	Updated    int              `json:"updated"`
	Disabled   int              `json:"disabled"`
	Tools      []DiscoveredTool `json:"tools"`
}

func specFromServer(server McpServer) mcpclient.ServerSpec {
	return mcpclient.ServerSpec{
		ID:        server.ID,
		Endpoint:  server.Endpoint,
		Transport: server.Transport,
		Headers:   server.HeadersJson,
		SecretRef: server.SecretRef,
		AuthMode:  server.AuthMode,
		TimeoutMs: server.TimeoutMs,
	}
}

// Test runs the initialize handshake against the server and persists the
// resulting status and lastCheckedAt.
func (h Handler) Test(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	repo := NewRepository(h.pool)
	server, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "mcp server not found")
			return
		}
		slog.Error("failed to get mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get mcp server")
		return
	}

	result := h.client.Test(r.Context(), specFromServer(server))
	if err := repo.MarkChecked(r.Context(), server.ID, result.Status); err != nil {
		slog.Error("failed to record mcp server check", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to record mcp server check")
		return
	}

	response := McpTestResult{
		OK:        result.OK,
		Status:    result.Status,
		LatencyMs: result.LatencyMs,
		Error:     result.Error,
	}
	if result.ServerInfo != nil {
		response.ServerInfo = &McpServerInfo{Name: result.ServerInfo.Name, Version: result.ServerInfo.Version}
	}
	h.recordAudit(r, "updated", server.ID, server.Name, testPayload(result.Status))
	apijson.Write(w, http.StatusOK, response)
}

// Discover lists the server's remote tools and syncs them into the tool
// catalog. Connection failures surface as 502 and mark the server degraded.
func (h Handler) Discover(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	repo := NewRepository(h.pool)
	server, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "mcp server not found")
			return
		}
		slog.Error("failed to get mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get mcp server")
		return
	}

	remoteTools, err := h.client.ListTools(r.Context(), specFromServer(server))
	if err != nil {
		if markErr := repo.MarkChecked(r.Context(), server.ID, "degraded"); markErr != nil {
			slog.Error("failed to record mcp server check", "error", markErr)
		}
		apijson.Error(w, http.StatusBadGateway, "failed to list tools on mcp server: "+err.Error())
		return
	}
	if err := repo.MarkChecked(r.Context(), server.ID, "healthy"); err != nil {
		slog.Error("failed to record mcp server check", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to record mcp server check")
		return
	}

	created, updated, disabled, tools, err := repo.DiscoverUpsert(r.Context(), h.workspaceID(r), server, remoteTools)
	if err != nil {
		slog.Error("failed to upsert discovered mcp tools", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to upsert discovered mcp tools")
		return
	}

	result := McpDiscoverResult{
		Discovered: len(remoteTools),
		Created:    created,
		Updated:    updated,
		Disabled:   disabled,
		Tools:      tools,
	}
	h.recordAudit(r, "updated", server.ID, server.Name, discoverPayload(result))
	apijson.Write(w, http.StatusOK, result)
}

func testPayload(status string) json.RawMessage {
	payload, err := json.Marshal(map[string]string{"check": "test", "status": status})
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return payload
}

func discoverPayload(result McpDiscoverResult) json.RawMessage {
	payload, err := json.Marshal(map[string]int{
		"discovered": result.Discovered,
		"created":    result.Created,
		"updated":    result.Updated,
		"disabled":   result.Disabled,
	})
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return payload
}

func (h Handler) recordAudit(r *http.Request, action, resourceID, resourceName string, payload json.RawMessage) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "mcp_server"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	event.PayloadJSON = payload
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}
