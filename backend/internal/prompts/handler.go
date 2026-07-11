package prompts

import (
	"log/slog"
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
	mirror      GitMirror
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string, mirror GitMirror) Handler {
	return Handler{pool: pool, workspaceID: workspaceID, mirror: mirror}
}

func (h Handler) List(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	prompts, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list prompts", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list prompts")
		return
	}
	apijson.Write(w, http.StatusOK, prompts)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	prompt, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		writePromptError(w, err, "prompt not found", "failed to get prompt")
		return
	}
	apijson.Write(w, http.StatusOK, prompt)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req UpsertPromptRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" || req.Template == "" {
		apijson.Error(w, http.StatusBadRequest, "name and template are required")
		return
	}
	repo := NewRepository(h.pool)
	prompt, versionID, auditID, err := repo.Create(r.Context(), h.workspaceID(r), req, actorFromRequest(r))
	if err != nil {
		slog.Error("failed to create prompt", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create prompt")
		return
	}
	h.attachGit(r, repo, prompt, versionID, auditID, "created")
	prompt = h.refresh(r, repo, prompt)
	apijson.Write(w, http.StatusCreated, prompt)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var req UpsertPromptRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" || req.Template == "" {
		apijson.Error(w, http.StatusBadRequest, "name and template are required")
		return
	}
	repo := NewRepository(h.pool)
	prompt, versionID, auditID, err := repo.Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req, actorFromRequest(r))
	if err != nil {
		writePromptError(w, err, "prompt not found", "failed to update prompt")
		return
	}
	h.attachGit(r, repo, prompt, versionID, auditID, "updated")
	prompt = h.refresh(r, repo, prompt)
	apijson.Write(w, http.StatusOK, prompt)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	repo := NewRepository(h.pool)
	prompt, auditID, err := repo.Delete(r.Context(), h.workspaceID(r), r.PathValue("id"), actorFromRequest(r))
	if err != nil {
		writePromptError(w, err, "prompt not found", "failed to delete prompt")
		return
	}
	h.attachGit(r, repo, prompt, prompt.VersionID, auditID, "deleted")
	apijson.Write(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (h Handler) ListVersions(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	versions, err := NewRepository(h.pool).ListVersions(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		slog.Error("failed to list prompt versions", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list prompt versions")
		return
	}
	apijson.Write(w, http.StatusOK, versions)
}

func (h Handler) ListAudit(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	events, err := NewRepository(h.pool).ListAudit(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		slog.Error("failed to list prompt audit", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list prompt audit")
		return
	}
	apijson.Write(w, http.StatusOK, events)
}

func (h Handler) attachGit(r *http.Request, repo Repository, prompt Prompt, versionID string, auditID string, action string) {
	sha, diff, err := h.mirror.CommitPrompt(r.Context(), prompt, action, actorFromRequest(r))
	if err != nil {
		slog.Error("failed to mirror prompt to git", "error", err)
		return
	}
	if err := repo.AttachGit(r.Context(), versionID, auditID, sha, diff); err != nil {
		slog.Error("failed to attach prompt git metadata", "error", err)
	}
}

// refresh re-reads the prompt so the response carries the git SHA attached
// after the write. The write already succeeded, so on re-fetch failure we log
// and return the pre-refresh prompt instead of failing the request.
func (h Handler) refresh(r *http.Request, repo Repository, prompt Prompt) Prompt {
	refreshed, err := repo.Get(r.Context(), h.workspaceID(r), prompt.ID)
	if err != nil {
		slog.Error("failed to re-fetch prompt after git attach", "error", err, "promptId", prompt.ID)
		return prompt
	}
	return refreshed
}

func actorFromRequest(r *http.Request) Actor {
	actor := Actor{ID: r.Header.Get("X-Actor-ID"), Email: r.Header.Get("X-Actor-Email")}
	if actor.ID == "" {
		actor.ID = "local-dev"
	}
	if actor.Email == "" {
		actor.Email = "local-dev@chatbots-platform.local"
	}
	return actor
}

func writePromptError(w http.ResponseWriter, err error, notFound string, internal string) {
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, notFound)
		return
	}
	slog.Error(internal, "error", err)
	apijson.Error(w, http.StatusInternalServerError, internal)
}
