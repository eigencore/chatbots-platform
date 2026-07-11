// Package nativetools holds the platform's native tool implementations
// (docs/tools-redesign.md §4). Code declares the catalog here; SyncCatalog
// reflects it into the database at boot, one direction only.
package nativetools

import (
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
)

// DefaultRegistry returns the registry of every native platform tool.
// Implementations land here as their domains are built: knowledge-base
// search, escalate-to-human, run-ocr-extractor, schedule-follow-up.
func DefaultRegistry() *toolexec.Registry {
	return toolexec.NewRegistry()
}
