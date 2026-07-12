// Package nativetools holds the platform's native tool implementations
// (docs/tools-redesign.md §4). Code declares the catalog here; SyncCatalog
// reflects it into the database at boot, one direction only.
package nativetools

import (
	"log/slog"

	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/jackc/pgx/v5/pgxpool"
)

// DefaultRegistry returns the registry of every native platform tool.
// Registration can only fail on a programmer error (duplicate/empty slug);
// that failure is logged and the tool is left out, which surfaces loudly
// downstream (agents that need it get a clear "not registered" error).
func DefaultRegistry(pool *pgxpool.Pool, embedders llmruntime.EmbedderSet) *toolexec.Registry {
	registry := toolexec.NewRegistry()
	register(registry, NewKBSearch(pool, embedders))
	return registry
}

func register(registry *toolexec.Registry, tool toolexec.NativeTool) {
	if err := registry.Register(tool); err != nil {
		slog.Error("failed to register native tool", "error", err)
	}
}
