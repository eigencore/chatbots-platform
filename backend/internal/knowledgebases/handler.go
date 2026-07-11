package knowledgebases

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
	queue       queue.Client
	embedders   llmruntime.EmbedderSet
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string, queueClient queue.Client, embedders llmruntime.EmbedderSet) Handler {
	return Handler{pool: pool, workspaceID: workspaceID, queue: queueClient, embedders: embedders}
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
	req.applyDefaults()
	if err := req.Validate(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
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
	req.applyDefaults()
	if err := req.Validate(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}

	repo := NewRepository(h.pool)
	previous, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to update knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update knowledge base")
		return
	}

	kb, err := repo.Update(r.Context(), h.workspaceID(r), r.PathValue("id"), req)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to update knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to update knowledge base")
		return
	}

	// Embedding config change -> re-embed sweep of stale chunks (rag-design §4).
	if previous.EmbeddingModel != kb.EmbeddingModel || previous.EmbeddingDims != kb.EmbeddingDims {
		h.enqueueReembed(r, kb)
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
	req.applyDefaults()
	if err := req.Validate(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}

	repo := NewRepository(h.pool)
	kb, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err == nil {
		var doc Document
		doc, err = repo.CreateDocument(r.Context(), h.workspaceID(r), kb.ID, req)
		if err == nil {
			if enqueueErr := h.enqueueIngest(r, kb, doc); enqueueErr != nil {
				slog.Error("failed to enqueue document ingestion", "error", enqueueErr, "documentId", doc.ID)
				apijson.Error(w, http.StatusInternalServerError, "failed to schedule document ingestion")
				return
			}
			h.recordAudit(r, "created", kb.ID, kb.Name, documentPayload(doc.ID))
			apijson.Write(w, http.StatusAccepted, doc)
			return
		}
	}
	if IsNotFound(err) {
		apijson.Error(w, http.StatusNotFound, "knowledge base not found")
		return
	}
	if errors.Is(err, ErrDuplicateContent) {
		apijson.Error(w, http.StatusConflict, err.Error())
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

// Search embeds the query (before any DB connection is taken) and runs the
// requested legs (api-contracts.md § Knowledge bases).
func (h Handler) Search(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req SearchRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if strings.TrimSpace(req.Query) == "" {
		apijson.Error(w, http.StatusBadRequest, "query is required")
		return
	}
	if err := req.applyDefaults(); err != nil {
		apijson.Error(w, http.StatusBadRequest, err.Error())
		return
	}

	repo := NewRepository(h.pool)
	kb, err := repo.Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "knowledge base not found")
			return
		}
		slog.Error("failed to load knowledge base", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to load knowledge base")
		return
	}

	queryVector := ""
	if req.Mode != "keyword" {
		embedder, err := h.embedders.For(kb.EmbeddingModel)
		if err != nil {
			apijson.Error(w, http.StatusBadRequest, err.Error())
			return
		}
		// One external call, made before Search acquires a connection.
		vectors, err := embedder.Embed(r.Context(), llmruntime.EmbedRequest{
			ModelID: kb.EmbeddingModel, Dims: kb.EmbeddingDims, Inputs: []string{req.Query},
		})
		if err != nil {
			slog.Error("failed to embed search query", "error", err, "kbId", kb.ID)
			apijson.Error(w, http.StatusBadGateway, "failed to embed query: "+err.Error())
			return
		}
		queryVector = kbingest.EncodeVector(vectors[0])
	}

	results, err := repo.Search(r.Context(), kb, req, queryVector)
	if err != nil {
		slog.Error("knowledge base search failed", "error", err, "kbId", kb.ID)
		apijson.Error(w, http.StatusInternalServerError, "search failed")
		return
	}
	apijson.Write(w, http.StatusOK, SearchResponse{Mode: req.Mode, Results: results})
}

func (h Handler) enqueueIngest(r *http.Request, kb KnowledgeBase, doc Document) error {
	task, err := kbingest.NewIngestTask(kb.WorkspaceID, doc.ID)
	if err != nil {
		return err
	}
	return h.queue.Enqueue(r.Context(), task)
}

func (h Handler) enqueueReembed(r *http.Request, kb KnowledgeBase) {
	taskID, err := id.New("task-reembed")
	if err == nil {
		var task queue.Task
		task, err = kbingest.NewReembedTask(taskID, kb.WorkspaceID, kb.ID)
		if err == nil {
			err = h.queue.Enqueue(r.Context(), task)
		}
	}
	if err != nil {
		// The sweep is recoverable (a later config change re-triggers it);
		// the update itself already succeeded.
		slog.Error("failed to enqueue re-embed sweep", "error", err, "kbId", kb.ID)
	}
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
