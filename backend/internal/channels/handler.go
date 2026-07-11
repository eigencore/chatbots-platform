package channels

import (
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

	channels, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list channels", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list channels")
		return
	}

	apijson.Write(w, http.StatusOK, channels)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertChannelRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	channel, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		status := http.StatusInternalServerError
		message := "failed to create channel"
		if errors.Is(err, apijson.ErrDatabaseNotConfigured) {
			status = http.StatusServiceUnavailable
			message = "DATABASE_URL is not configured"
		}
		slog.Error("failed to create channel", "error", err)
		apijson.Error(w, status, message)
		return
	}

	h.recordAudit(r, "created", channel)

	apijson.Write(w, http.StatusCreated, channel)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	channel, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "channel not found")
			return
		}
		slog.Error("failed to get channel", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get channel")
		return
	}

	apijson.Write(w, http.StatusOK, channel)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertChannelRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	channel, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "channel not found")
			return
		}
		slog.Error("failed to update channel", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update channel")
		return
	}

	h.recordAudit(r, "updated", channel)

	apijson.Write(w, http.StatusOK, channel)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	channel, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "channel not found")
			return
		}
		slog.Error("failed to delete channel", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete channel")
		return
	}

	h.recordAudit(r, "deleted", channel)

	apijson.Write(w, http.StatusOK, map[string]string{"status": "disabled"})
}

func (h Handler) recordAudit(r *http.Request, action string, channel Channel) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "channel"
	event.ResourceID = channel.ID
	event.ResourceName = channel.Name
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}
