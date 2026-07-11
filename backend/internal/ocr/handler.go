package ocr

import (
	"log/slog"
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
	"github.com/aleon/chatbots-platform/backend/internal/ocrexec"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
	queue       queue.Client
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string, queueClient queue.Client) Handler {
	return Handler{pool: pool, workspaceID: workspaceID, queue: queueClient}
}

func (h Handler) ListExtractors(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	extractors, err := NewRepository(h.pool).ListExtractors(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list OCR extractors", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list OCR extractors")
		return
	}

	apijson.Write(w, http.StatusOK, extractors)
}

func (h Handler) CreateExtractor(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateExtractorRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" {
		apijson.Error(w, http.StatusBadRequest, "name is required")
		return
	}

	extractor, err := NewRepository(h.pool).CreateExtractor(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create OCR extractor", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create OCR extractor")
		return
	}

	h.audit(r, "created", extractor.ID, extractor.Name)
	apijson.Write(w, http.StatusCreated, extractor)
}

func (h Handler) audit(r *http.Request, action, resourceID, resourceName string) {
	event := audit.FromRequest(r, h.workspaceID(r))
	event.Action = action
	event.ResourceType = "ocr"
	event.ResourceID = resourceID
	event.ResourceName = resourceName
	audit.NewRecorder(h.pool).RecordOrLog(r.Context(), event)
}

func (h Handler) GetExtractor(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	extractor, err := NewRepository(h.pool).GetExtractor(r.Context(), h.workspaceID(r), r.PathValue("id"))
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "OCR extractor not found")
			return
		}
		slog.Error("failed to get OCR extractor", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to get OCR extractor")
		return
	}

	apijson.Write(w, http.StatusOK, extractor)
}

func (h Handler) ListBindings(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	bindings, err := NewRepository(h.pool).ListBindings(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list OCR bindings", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list OCR bindings")
		return
	}

	apijson.Write(w, http.StatusOK, bindings)
}

func (h Handler) CreateBinding(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateBindingRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.Name == "" || req.ExtractorVersionID == "" || req.ConsumerType == "" || req.ConsumerID == "" {
		apijson.Error(w, http.StatusBadRequest, "name, extractorVersionId, consumerType, and consumerId are required")
		return
	}

	binding, err := NewRepository(h.pool).CreateBinding(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create OCR binding", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create OCR binding")
		return
	}

	h.audit(r, "created", binding.ID, binding.Name)
	apijson.Write(w, http.StatusCreated, binding)
}

func (h Handler) ListRuns(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	runs, err := NewRepository(h.pool).ListRuns(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list OCR runs", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list OCR runs")
		return
	}

	apijson.Write(w, http.StatusOK, runs)
}

func (h Handler) CreateRun(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	var req CreateRunRequest
	if err := apijson.Decode(r, &req); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if req.ExtractorVersionID == "" || req.SourceURI == "" {
		apijson.Error(w, http.StatusBadRequest, "extractorVersionId and sourceUri are required")
		return
	}

	repo := NewRepository(h.pool)
	run, err := repo.CreateRun(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create OCR run", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create OCR run")
		return
	}

	// Schedule processing. A run that cannot be scheduled is failed loudly
	// instead of sitting 'queued' forever with no consumer.
	task, err := ocrexec.NewTask(run.WorkspaceID, run.ID)
	if err == nil {
		err = h.queue.Enqueue(r.Context(), task)
	}
	if err != nil {
		slog.Error("failed to enqueue OCR run", "error", err, "runId", run.ID)
		if markErr := repo.MarkRunFailed(r.Context(), run.ID, "failed to schedule run"); markErr != nil {
			slog.Error("failed to mark unscheduled OCR run as failed", "error", markErr, "runId", run.ID)
		}
		apijson.Error(w, http.StatusInternalServerError, "failed to schedule OCR run")
		return
	}

	apijson.Write(w, http.StatusAccepted, run)
}

func (h Handler) ListTaxonomyClasses(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}

	classes, err := NewRepository(h.pool).ListTaxonomyClasses(r.Context(), h.workspaceID(r))
	if err != nil {
		slog.Error("failed to list OCR taxonomy classes", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list OCR taxonomy classes")
		return
	}

	apijson.Write(w, http.StatusOK, classes)
}
