package contacts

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

	contacts, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list contacts", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list contacts")
		return
	}

	apijson.Write(w, http.StatusOK, contacts)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertContactRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	contact, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		if IsUniqueViolation(err) {
			apijson.Error(w, http.StatusConflict, "a contact with this externalId already exists")
			return
		}
		slog.Error("failed to create contact", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create contact")
		return
	}

	h.recordAudit(r, "created", contact)
	apijson.Write(w, http.StatusCreated, contact)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	contact, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "contact not found")
			return
		}
		slog.Error("failed to get contact", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get contact")
		return
	}

	apijson.Write(w, http.StatusOK, contact)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertContactRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	contact, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "contact not found")
			return
		}
		if IsUniqueViolation(err) {
			apijson.Error(w, http.StatusConflict, "a contact with this externalId already exists")
			return
		}
		slog.Error("failed to update contact", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update contact")
		return
	}

	h.recordAudit(r, "updated", contact)
	apijson.Write(w, http.StatusOK, contact)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	contact, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "contact not found")
			return
		}
		slog.Error("failed to delete contact", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete contact")
		return
	}

	h.recordAudit(r, "deleted", contact)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "archived"})
}

func (h Handler) recordAudit(r *http.Request, action string, contact Contact) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "contact"
	event.ResourceID = contact.ID
	event.ResourceName = contact.Name
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}
