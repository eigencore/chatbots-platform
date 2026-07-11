package tools

import (
	"log/slog"
	"net/http"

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

	tools, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list tools", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list tools")
		return
	}

	apijson.Write(w, http.StatusOK, tools)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateToolRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	tool, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create tool", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create tool")
		return
	}

	h.audit(r, "created", tool.ID, tool.Name)
	apijson.Write(w, http.StatusCreated, tool)
}

func (h Handler) audit(r *http.Request, action, resourceID, resourceName string) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "tool"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateToolRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	tool, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "tool not found")
			return
		}
		slog.Error("failed to update tool", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update tool")
		return
	}

	h.audit(r, "updated", tool.ID, tool.Name)
	apijson.Write(w, http.StatusOK, tool)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	name, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "tool not found")
			return
		}
		slog.Error("failed to delete tool", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete tool")
		return
	}

	h.audit(r, "deleted", r.PathValue("id"), name)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "archived"})
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	tool, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "tool not found")
			return
		}
		slog.Error("failed to get tool", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get tool")
		return
	}

	apijson.Write(w, http.StatusOK, tool)
}
