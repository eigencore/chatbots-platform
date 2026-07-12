package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/config"
	"github.com/aleon/chatbots-platform/backend/internal/db"
	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/ocrexec"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/worker"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.New(slog.NewJSONHandler(os.Stderr, nil)).Error("invalid config", "error", err)
		os.Exit(1)
	}

	logger := newLogger(cfg.LogLevel)
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.NewPool(ctx, cfg.DatabaseURL, cfg.DBMaxConns, cfg.DBStatementTimeout)
	if err != nil {
		logger.Error("failed to initialize database pool", "error", err)
		os.Exit(1)
	}
	if pool == nil {
		logger.Error("DATABASE_URL is required for the worker")
		os.Exit(1)
	}
	defer pool.Close()

	handlers := buildHandlers(pool)
	hostname, _ := os.Hostname()

	switch cfg.QueueDriver {
	case "postgres":
		// Local dev: poll queue_tasks directly.
		client := queue.NewPostgresClient(pool, cfg.QueueVisibilityTimeout)
		w := worker.New(client, hostname, cfg.WorkerConcurrency, cfg.WorkerPollInterval, logger)
		for _, handler := range handlers {
			if err := w.Register(handler); err != nil {
				logger.Error("failed to register handler", "error", err)
				os.Exit(1)
			}
		}
		logger.Info("worker started",
			"driver", cfg.QueueDriver,
			"concurrency", cfg.WorkerConcurrency,
			"pollInterval", cfg.WorkerPollInterval.String(),
		)
		if err := w.Run(ctx); err != nil {
			logger.Error("worker stopped with error", "error", err)
			os.Exit(1)
		}

	case "cloudtasks":
		// Cloud Run: Cloud Tasks pushes deliveries over HTTP; no polling.
		verifier, err := worker.NewGoogleTokenVerifier(ctx)
		if err != nil {
			logger.Error("failed to create OIDC verifier", "error", err)
			os.Exit(1)
		}
		push := worker.NewPushServer(
			queue.NewPostgresClient(pool, cfg.QueueVisibilityTimeout),
			verifier,
			worker.PushServerConfig{
				Audience:       cfg.CloudTasksWorkerURL,
				ServiceAccount: cfg.CloudTasksServiceAccount,
				MaxAttempts:    cfg.CloudTasksMaxAttempts,
				WorkerID:       hostname,
			},
			logger,
		)
		for _, handler := range handlers {
			if err := push.Register(handler); err != nil {
				logger.Error("failed to register handler", "error", err)
				os.Exit(1)
			}
		}
		if err := runPushServer(ctx, cfg, push.Routes(), logger); err != nil {
			logger.Error("worker stopped with error", "error", err)
			os.Exit(1)
		}

	default:
		logger.Error("unknown QUEUE_DRIVER", "driver", cfg.QueueDriver)
		os.Exit(1)
	}

	logger.Info("worker stopped")
}

// buildHandlers wires every task handler once; both dispatch modes (polling
// and push) execute the same set.
func buildHandlers(pool *pgxpool.Pool) []worker.Handler {
	providers := ocrexec.NewProviderSet(
		ocrexec.NewAnthropicProvider(),
		ocrexec.NewOpenAIProvider(),
		ocrexec.NewGoogleProvider(),
	)
	embedders := llmruntime.EmbedderSet{
		"openai": llmruntime.NewOpenAIEmbedder(),
		"google": llmruntime.NewGoogleEmbedder(),
	}
	kbRunner := kbingest.NewRunner(pool, embedders)
	return []worker.Handler{
		ocrexec.NewHandler(ocrexec.NewRunner(pool, providers)),
		kbingest.NewIngestHandler(kbRunner),
		kbingest.NewReembedHandler(kbRunner),
	}
}

func runPushServer(ctx context.Context, cfg config.Config, handler http.Handler, logger *slog.Logger) error {
	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		// Task executions (agent loops, OCR, ingestion) run for minutes; the
		// write timeout must outlive the slowest handler, and the Cloud Run
		// request timeout is the real ceiling.
		WriteTimeout: 15 * time.Minute,
		IdleTimeout:  60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("worker push server listening", "addr", server.Addr, "driver", "cloudtasks")
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdownCtx)
}

func newLogger(level string) *slog.Logger {
	var slogLevel slog.Level
	switch level {
	case "debug":
		slogLevel = slog.LevelDebug
	case "warn":
		slogLevel = slog.LevelWarn
	case "error":
		slogLevel = slog.LevelError
	default:
		slogLevel = slog.LevelInfo
	}

	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slogLevel}))
}
