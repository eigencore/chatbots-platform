package mcpservers

import (
	"log/slog"
	"net/http"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string) Handler {
	return Handler{pool: pool, workspaceID: workspaceID}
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

	server, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create mcp server", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create mcp server")
		return
	}

	h.recordAudit(r, "created", server.ID, server.Name)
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

	h.recordAudit(r, "updated", server.ID, server.Name)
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

	h.recordAudit(r, "deleted", serverID, name)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "offline"})
}

func (h Handler) recordAudit(r *http.Request, action, resourceID, resourceName string) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "mcp_server"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}
