package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/aleon/chatbots-platform/backend/internal/config"
	"github.com/aleon/chatbots-platform/backend/internal/db"
	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/ocrexec"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/worker"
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

	var client queue.Client
	switch cfg.QueueDriver {
	case "postgres":
		client = queue.NewPostgresClient(pool, cfg.QueueVisibilityTimeout)
	case "cloudtasks":
		client = queue.CloudTasksClient{}
	default:
		logger.Error("unknown QUEUE_DRIVER", "driver", cfg.QueueDriver)
		os.Exit(1)
	}

	hostname, _ := os.Hostname()
	w := worker.New(client, hostname, cfg.WorkerConcurrency, cfg.WorkerPollInterval, logger)

	providers := ocrexec.NewProviderSet(
		ocrexec.NewAnthropicProvider(),
		ocrexec.NewOpenAIProvider(),
		ocrexec.NewGoogleProvider(),
	)
	if err := w.Register(ocrexec.NewHandler(ocrexec.NewRunner(pool, providers))); err != nil {
		logger.Error("failed to register OCR handler", "error", err)
		os.Exit(1)
	}

	embedders := llmruntime.EmbedderSet{
		"openai": llmruntime.NewOpenAIEmbedder(),
		"google": llmruntime.NewGoogleEmbedder(),
	}
	kbRunner := kbingest.NewRunner(pool, embedders)
	if err := w.Register(kbingest.NewIngestHandler(kbRunner)); err != nil {
		logger.Error("failed to register KB ingest handler", "error", err)
		os.Exit(1)
	}
	if err := w.Register(kbingest.NewReembedHandler(kbRunner)); err != nil {
		logger.Error("failed to register KB re-embed handler", "error", err)
		os.Exit(1)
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
	logger.Info("worker stopped")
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
