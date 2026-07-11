package ocr

import (
	"log/slog"
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	pool        *pgxpool.Pool
	workspaceID func(*http.Request) string
}

func NewHandler(pool *pgxpool.Pool, workspaceID func(*http.Request) string) Handler {
	return Handler{pool: pool, workspaceID: workspaceID}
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

	apijson.Write(w, http.StatusCreated, extractor)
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

	run, err := NewRepository(h.pool).CreateRun(r.Context(), h.workspaceID(r), req)
	if err != nil {
		slog.Error("failed to create OCR run", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to create OCR run")
		return
	}

	apijson.Write(w, http.StatusAccepted, run)
}
