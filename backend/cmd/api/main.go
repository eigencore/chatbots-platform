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
	"github.com/aleon/chatbots-platform/backend/internal/httpapi"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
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
	if pool != nil {
		defer pool.Close()

		// Sync only reads definitions; runtime deps are wired in httpapi.
		syncCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		syncResult, err := toolexec.SyncCatalog(syncCtx, pool, nativetools.DefaultRegistry(pool, nil))
		cancel()
		if err != nil {
			logger.Error("failed to sync native tool catalog", "error", err)
			os.Exit(1)
		}
		logger.Info("native tool catalog synced",
			"created", syncResult.Created,
			"newVersions", syncResult.NewVersions,
			"unchanged", syncResult.Unchanged,
		)
	}

	var queueClient queue.Client
	if pool != nil {
		switch cfg.QueueDriver {
		case "postgres":
			queueClient = queue.NewPostgresClient(pool, cfg.QueueVisibilityTimeout)
		case "cloudtasks":
			queueClient, err = queue.NewCloudTasksClient(ctx, pool, queue.CloudTasksConfig{
				Project:        cfg.CloudTasksProject,
				Location:       cfg.CloudTasksLocation,
				QueuePrefix:    cfg.CloudTasksQueuePrefix,
				WorkerURL:      cfg.CloudTasksWorkerURL,
				ServiceAccount: cfg.CloudTasksServiceAccount,
			})
			if err != nil {
				logger.Error("failed to create cloud tasks client", "error", err)
				os.Exit(1)
			}
		}
	}

	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           httpapi.NewServer(cfg, pool, queueClient, logger),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      cfg.WriteTimeout,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		logger.Info("api server listening", "addr", server.Addr, "env", cfg.AppEnv)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("api server failed", "error", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := server.Shutdown(shutdownCtx); err != nil {
		logger.Error("api server shutdown failed", "error", err)
		os.Exit(1)
	}

	logger.Info("api server stopped")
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
