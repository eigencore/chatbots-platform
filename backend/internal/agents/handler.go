package agents

import (
	"encoding/json"
	"errors"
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

	agents, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list agents", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list agents")
		return
	}

	apijson.Write(w, http.StatusOK, agents)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateAgentRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	agent, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		status := http.StatusInternalServerError
		message := "failed to create agent"
		if errors.Is(err, apijson.ErrDatabaseNotConfigured) {
			status = http.StatusServiceUnavailable
			message = "DATABASE_URL is not configured"
		}
		slog.Error("failed to create agent", "error", err)
		apijson.Error(w, status, message)
		return
	}

	h.audit(r, "created", agent.ID, agent.Name)
	apijson.Write(w, http.StatusCreated, agent)
}

func (h Handler) audit(r *http.Request, action, resourceID, resourceName string) {
	h.auditWithPayload(r, action, resourceID, resourceName, nil)
}

func (h Handler) auditWithPayload(r *http.Request, action, resourceID, resourceName string, payload json.RawMessage) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "agent"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	event.PayloadJSON = payload
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateAgentRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	agent, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "agent not found")
			return
		}
		slog.Error("failed to update agent", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update agent")
		return
	}

	h.audit(r, "updated", agent.ID, agent.Name)
	apijson.Write(w, http.StatusOK, agent)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	name, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "agent not found")
			return
		}
		slog.Error("failed to delete agent", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete agent")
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

	agent, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "agent not found")
			return
		}
		slog.Error("failed to get agent", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get agent")
		return
	}

	apijson.Write(w, http.StatusOK, agent)
}
