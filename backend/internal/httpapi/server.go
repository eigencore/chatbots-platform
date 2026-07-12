package httpapi

import (
	"log/slog"
	"net/http"

	"github.com/aleon/chatbots-platform/backend/internal/agents"
	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/audit"
	"github.com/aleon/chatbots-platform/backend/internal/auth"
	"github.com/aleon/chatbots-platform/backend/internal/channels"
	"github.com/aleon/chatbots-platform/backend/internal/chat"
	"github.com/aleon/chatbots-platform/backend/internal/clientip"
	"github.com/aleon/chatbots-platform/backend/internal/config"
	"github.com/aleon/chatbots-platform/backend/internal/contacts"
	"github.com/aleon/chatbots-platform/backend/internal/health"
	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/llm"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/llmtrace"
	"github.com/aleon/chatbots-platform/backend/internal/mcpclient"
	"github.com/aleon/chatbots-platform/backend/internal/mcpservers"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/aleon/chatbots-platform/backend/internal/ocr"
	"github.com/aleon/chatbots-platform/backend/internal/prompts"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/skills"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/aleon/chatbots-platform/backend/internal/tools"
	"github.com/jackc/pgx/v5/pgxpool"
)

// NewServer wires the api service. queueClient dispatches async work; it is
// built by the caller (cmd/api) because the cloudtasks driver needs a startup
// context and can fail loudly. A nil queueClient (pool-less tests) falls back
// to a client that errors on every call.
func NewServer(cfg config.Config, pool *pgxpool.Pool, queueClient queue.Client, logger *slog.Logger) http.Handler {
	clientip.SetTrustProxyHeaders(cfg.TrustProxyHeaders)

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
	mux.HandleFunc("GET /api/v1/agents/{id}/versions/{version}/capabilities", agentsHandler.ListCapabilities)
	mux.HandleFunc("PUT /api/v1/agents/{id}/versions/{version}/capabilities", agentsHandler.ReplaceCapabilities)

	toolsHandler := tools.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/tools", toolsHandler.List)
	mux.HandleFunc("POST /api/v1/tools", toolsHandler.Create)
	mux.HandleFunc("GET /api/v1/tools/{id}", toolsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/tools/{id}", toolsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/tools/{id}", toolsHandler.Delete)

	if queueClient == nil {
		queueClient = queue.Unavailable{}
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

	skillsHandler := skills.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/skills", skillsHandler.List)
	mux.HandleFunc("POST /api/v1/skills", skillsHandler.Create)
	mux.HandleFunc("GET /api/v1/skills/{id}", skillsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/skills/{id}", skillsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/skills/{id}", skillsHandler.Delete)

	channelsHandler := channels.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/channels", channelsHandler.List)
	mux.HandleFunc("POST /api/v1/channels", channelsHandler.Create)
	mux.HandleFunc("GET /api/v1/channels/{id}", channelsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/channels/{id}", channelsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/channels/{id}", channelsHandler.Delete)

	mcpClient := mcpclient.New(toolexec.UnconfiguredResolver{})
	mcpHandler := mcpservers.NewHandler(pool, workspaceID, mcpClient)
	mux.HandleFunc("GET /api/v1/mcp-servers", mcpHandler.List)
	mux.HandleFunc("POST /api/v1/mcp-servers", mcpHandler.Create)
	mux.HandleFunc("GET /api/v1/mcp-servers/{id}", mcpHandler.Get)
	mux.HandleFunc("PATCH /api/v1/mcp-servers/{id}", mcpHandler.Update)
	mux.HandleFunc("DELETE /api/v1/mcp-servers/{id}", mcpHandler.Delete)
	mux.HandleFunc("POST /api/v1/mcp-servers/{id}/test", mcpHandler.Test)
	mux.HandleFunc("POST /api/v1/mcp-servers/{id}/discover", mcpHandler.Discover)

	embedders := llmruntime.EmbedderSet{
		"openai": llmruntime.NewOpenAIEmbedder(),
		"google": llmruntime.NewGoogleEmbedder(),
	}
	kbHandler := knowledgebases.NewHandler(pool, workspaceID, queueClient, embedders)
	mux.HandleFunc("GET /api/v1/knowledge-bases", kbHandler.List)
	mux.HandleFunc("POST /api/v1/knowledge-bases", kbHandler.Create)
	mux.HandleFunc("GET /api/v1/knowledge-bases/{id}", kbHandler.Get)
	mux.HandleFunc("PATCH /api/v1/knowledge-bases/{id}", kbHandler.Update)
	mux.HandleFunc("DELETE /api/v1/knowledge-bases/{id}", kbHandler.Delete)
	mux.HandleFunc("GET /api/v1/knowledge-bases/{id}/documents", kbHandler.ListDocuments)
	mux.HandleFunc("POST /api/v1/knowledge-bases/{id}/documents", kbHandler.CreateDocument)
	mux.HandleFunc("DELETE /api/v1/knowledge-bases/{id}/documents/{docId}", kbHandler.DeleteDocument)
	mux.HandleFunc("POST /api/v1/knowledge-bases/{id}/search", kbHandler.Search)

	contactsHandler := contacts.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/contacts", contactsHandler.List)
	mux.HandleFunc("POST /api/v1/contacts", contactsHandler.Create)
	mux.HandleFunc("GET /api/v1/contacts/{id}", contactsHandler.Get)
	mux.HandleFunc("PATCH /api/v1/contacts/{id}", contactsHandler.Update)
	mux.HandleFunc("DELETE /api/v1/contacts/{id}", contactsHandler.Delete)

	auditHandler := audit.NewHandler(pool, workspaceID)
	mux.HandleFunc("GET /api/v1/audit-events", auditHandler.List)

	// AI chat: streaming runs in this service by design (interactive latency;
	// docs/DECISIONS-PENDING.md) with strict connection discipline in the loop.
	var chatHandler *chat.Handler
	if pool != nil {
		providers := llmruntime.ProviderSet{
			"anthropic": llmruntime.NewAnthropicProvider(),
			"openai":    llmruntime.NewOpenAIProvider(),
			"google":    llmruntime.NewGoogleProvider(),
		}
		executor := toolexec.NewExecutor(
			toolexec.NewHTTPExecutor(false),
			nativetools.DefaultRegistry(pool, embedders),
			toolexec.NewRunRecorder(pool),
			toolexec.UnconfiguredResolver{},
			mcpclient.NewInvoker(pool, mcpClient),
		)
		loop := chat.NewLoop(chat.NewRepository(pool), agents.NewRepository(pool), providers,
			executor, llmtrace.NewRecorder(pool), logger, chat.LoopConfig{
				ProviderMaxAttempts: cfg.ChatProviderMaxRetries,
				ToolConcurrency:     cfg.ChatToolConcurrency,
				HistoryTokenBudget:  cfg.ChatHistoryTokenBudget,
			})
		chatHandler = chat.NewHandler(pool, workspaceID, loop, cfg.ChatStreamTimeout)
	} else {
		chatHandler = chat.NewHandler(nil, workspaceID, chat.Loop{}, cfg.ChatStreamTimeout)
	}
	mux.HandleFunc("GET /api/v1/conversations", chatHandler.List)
	mux.HandleFunc("POST /api/v1/conversations", chatHandler.Create)
	mux.HandleFunc("GET /api/v1/conversations/{id}", chatHandler.Get)
	mux.HandleFunc("PATCH /api/v1/conversations/{id}", chatHandler.Update)
	mux.HandleFunc("DELETE /api/v1/conversations/{id}", chatHandler.Delete)
	mux.HandleFunc("GET /api/v1/conversations/{id}/messages", chatHandler.ListMessages)
	mux.HandleFunc("POST /api/v1/conversations/{id}/messages", chatHandler.PostMessage)

	// Session cookies must be Secure everywhere except plain-HTTP local dev.
	secureCookies := cfg.AppEnv != "development"
	authHandler := auth.NewHandler(pool, cfg.AuthAllowOpenSignup, secureCookies)
	mux.HandleFunc("POST /api/v1/auth/register", authHandler.Register)
	mux.HandleFunc("POST /api/v1/auth/login", authHandler.Login)
	mux.HandleFunc("POST /api/v1/auth/logout", authHandler.Logout)
	mux.HandleFunc("GET /api/v1/auth/me", authHandler.Me)
	mux.HandleFunc("POST /api/v1/auth/invitations/accept", authHandler.AcceptInvitation)
	mux.HandleFunc("GET /api/v1/organizations", authHandler.ListOrganizations)
	mux.HandleFunc("POST /api/v1/organizations/{orgId}/workspaces", authHandler.CreateWorkspace)
	mux.HandleFunc("GET /api/v1/organizations/{orgId}/members", authHandler.ListMembers)
	mux.HandleFunc("PATCH /api/v1/organizations/{orgId}/members/{userId}", authHandler.UpdateMember)
	mux.HandleFunc("DELETE /api/v1/organizations/{orgId}/members/{userId}", authHandler.RemoveMember)
	mux.HandleFunc("GET /api/v1/organizations/{orgId}/invitations", authHandler.ListInvitations)
	mux.HandleFunc("POST /api/v1/organizations/{orgId}/invitations", authHandler.CreateInvitation)

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		apijson.Error(w, http.StatusNotFound, "not found")
	})

	var protected http.Handler = mux
	if pool != nil {
		protected = auth.NewMiddleware(auth.NewRepository(pool), cfg.AuthMode).Wrap(mux)
	}

	return requestLogger(logger, cors(cfg.CORSAllowedOrigins, requestTimeout(cfg.RequestTimeout, protected)))
}
