package skills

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

	skills, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list skills", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list skills")
		return
	}

	apijson.Write(w, http.StatusOK, skills)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	skill, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "skill not found")
			return
		}
		slog.Error("failed to get skill", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get skill")
		return
	}

	apijson.Write(w, http.StatusOK, skill)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertSkillRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	skill, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		if IsUnknownPrompt(err) {
			apijson.Error(w, http.StatusBadRequest, "unknown promptId")
			return
		}
		slog.Error("failed to create skill", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create skill")
		return
	}

	h.recordAudit(r, "created", skill.ID, skill.Name)
	apijson.Write(w, http.StatusCreated, skill)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertSkillRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	skill, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "skill not found")
			return
		}
		if IsUnknownPrompt(err) {
			apijson.Error(w, http.StatusBadRequest, "unknown promptId")
			return
		}
		slog.Error("failed to update skill", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update skill")
		return
	}

	h.recordAudit(r, "updated", skill.ID, skill.Name)
	apijson.Write(w, http.StatusOK, skill)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	skillID := r.PathValue("id")
	name, err := NewRepository(h.pool).Delete(r.Context(), h.workspaceID(r), skillID)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "skill not found")
			return
		}
		slog.Error("failed to delete skill", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete skill")
		return
	}

	h.recordAudit(r, "deleted", skillID, name)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "archived"})
}

func (h Handler) recordAudit(r *http.Request, action string, resourceID string, resourceName string) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "skill"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}
