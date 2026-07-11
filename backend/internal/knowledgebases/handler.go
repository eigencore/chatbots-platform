package knowledgebases

import (
	"encoding/json"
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

	bases, err := NewRepository(h.pool).List(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list knowledge bases", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list knowledge bases")
		return
	}

	apijson.Write(w, http.StatusOK, bases)
}

func (h Handler) Create(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertKnowledgeBaseRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	kb, err := NewRepository(h.pool).Create(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create knowledge base")
		return
	}

	h.recordAudit(r, "created", kb.ID, kb.Name, nil)
	apijson.Write(w, http.StatusCreated, kb)
}

func (h Handler) Get(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	kb, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to get knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get knowledge base")
		return
	}

	apijson.Write(w, http.StatusOK, kb)
}

func (h Handler) Update(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req UpsertKnowledgeBaseRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	kb, err := NewRepository(h.pool).Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to update knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update knowledge base")
		return
	}

	h.recordAudit(r, "updated", kb.ID, kb.Name, nil)
	apijson.Write(w, http.StatusOK, kb)
}

func (h Handler) Delete(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	repo := NewRepository(h.pool)
	kb, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err == nil {
		err = repo.Delete(r.Context(), h.workspaceID(r), kb.ID)
	}
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to delete knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete knowledge base")
		return
	}

	h.recordAudit(r, "deleted", kb.ID, kb.Name, nil)
	apijson.Write(w, http.StatusOK, map[string]string{"status": "archived"})
}

func (h Handler) ListDocuments(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	docs, err := NewRepository(h.pool).ListDocuments(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to list knowledge base documents", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list knowledge base documents")
		return
	}

	apijson.Write(w, http.StatusOK, docs)
}

func (h Handler) CreateDocument(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateDocumentRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Title) == "" {
		apijson.Error(w, http.StatusBadRequest, "title is required")
		return
	}

	repo := NewRepository(h.pool)
	kb, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err == nil {
		var doc Document
		doc, err = repo.CreateDocument(r.Context(), h.workspaceID(r), kb.ID, req)
		if err == nil {
			h.recordAudit(r, "created", kb.ID, kb.Name, documentPayload(doc.ID))
			apijson.Write(w, http.StatusCreated, doc)
			return
		}
	}
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "knowledge base not found")
		return
	}
	slog.Error("failed to create knowledge base document", "error", err)
	apijson.Error(w, http.StatusInternalServerError, "failed to create knowledge base document")
}

func (h Handler) DeleteDocument(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	repo := NewRepository(h.pool)
	kb, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to delete knowledge base document", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete knowledge base document")
		return
	}

	docID := r.PathValue("docId")
	if err := repo.DeleteDocument(r.Context(), h.workspaceID(r), kb.ID, docID); err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "document not found")
			return
		}
		slog.Error("failed to delete knowledge base document", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to delete knowledge base document")
		return
	}

	h.recordAudit(r, "deleted", kb.ID, kb.Name, documentPayload(docID))
	apijson.Write(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (h Handler) recordAudit(r *http.Request, action string, kbID string, kbName string, payload json.RawMessage) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "knowledge_base"
	event.ResourceID = kbID
	event.ResourceName = kbName
	event.PayloadJSON = payload
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}

func documentPayload(docID string) json.RawMessage {
	payload, err := json.Marshal(map[string]string{"documentId": docID})
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return payload
}
