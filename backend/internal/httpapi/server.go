package httpapi

import (
	"log/slog"
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/agents"
	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/config"
	"github.com/aleon/chatbots-platform/backend/internal/health"
	"github.com/aleon/chatbots-platform/backend/internal/llm"
	"github.com/aleon/chatbots-platform/backend/internal/ocr"
	"github.com/aleon/chatbots-platform/backend/internal/prompts"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/tools"
	"github.com/jackc/pgx/v5/pgxpool"
)

func NewServer(cfg config.Config, pool *pgxpool.Pool, logger *slog.Logger) http.Handler {
	mux := http.NewServeMux()

	healthHandler := health.NewHandler(pool)
	mux.HandleFunc("GET /healthz", healthHandler.Healthz)
	mux.HandleFunc("GET /readyz", healthHandler.Readyz)

	llmHandler := llm.NewHandler(llm.DefaultCatalog())
	mux.HandleFunc("GET /api/v1/llm/providers", llmHandler.ListProviders)
	mux.HandleFunc("GET /api/v1/llm/models", llmHandler.ListModels)

	agentsHandler := agents.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/agents", agentsHandler.List)
	mux.HandleFunc("POST /api/v1/agents", agentsHandler.Create)
	mux.HandleFunc("GET /api/v1/agents/{id}", agentsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/agents/{id}", agentsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/agents/{id}", agentsHandler.Delete)

	toolsHandler := tools.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/tools", toolsHandler.List)
	mux.HandleFunc("POST /api/v1/tools", toolsHandler.Create)
	mux.HandleFunc("GET /api/v1/tools/{id}", toolsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/tools/{id}", toolsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/tools/{id}", toolsHandler.Delete)

	var queueClient queue.Client = queue.CloudTasksClient{}
	if pool != nil && cfg.QueueDriver == "postgres" {
		queueClient = queue.NewPostgresClient(pool, cfg.QueueVisibilityTimeout)
	}

	ocrHandler := ocr.NewHandler(pool, workspaceID, queueClient)
	mux.HandleFunc("GET /api/v1/ocr/extractors", ocrHandler.ListExtractors)
	mux.HandleFunc("POST /api/v1/ocr/extractors", ocrHandler.CreateExtractor)
	mux.HandleFunc("GET /api/v1/ocr/extractors/{id}", ocrHandler.GetExtractor)
	mux.HandleFunc("GET /api/v1/ocr/bindings", ocrHandler.ListBindings)
	mux.HandleFunc("POST /api/v1/ocr/bindings", ocrHandler.CreateBinding)
	mux.HandleFunc("GET /api/v1/ocr/runs", ocrHandler.ListRuns)
	mux.HandleFunc("POST /api/v1/ocr/runs", ocrHandler.CreateRun)
	mux.HandleFunc("GET /api/v1/ocr/taxonomy-classes", ocrHandler.ListTaxonomyClasses)

	promptsHandler := prompts.NewHandler(pool, workspaceID, prompts.NewGitMirror(cfg.PromptGitRepoPath))
	mux.HandleFunc("GET /api/v1/prompts", promptsHandler.List)
	mux.HandleFunc("POST /api/v1/prompts", promptsHandler.Create)
	mux.HandleFunc("GET /api/v1/prompts/{id}", promptsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/prompts/{id}", promptsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/prompts/{id}", promptsHandler.Delete)
	mux.HandleFunc("GET /api/v1/prompts/{id}/versions", promptsHandler.ListVersions)
	mux.HandleFunc("GET /api/v1/prompts/{id}/audit", promptsHandler.ListAudit)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		apijson.Error(w, http.StatusNotFound, "not found")
	})

	return requestLogger(logger, cors(requestTimeout(cfg.RequestTimeout, mux)))
}
