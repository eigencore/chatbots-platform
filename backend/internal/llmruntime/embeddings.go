package llmruntime

import (
	"context"
	"fmt"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// EmbedRequest is one batched embedding call. Callers guarantee the batch
// size stays within provider limits (<= 100 inputs).
type EmbedRequest struct {
	ModelID string   // "<provider>/<model>", e.g. "openai/text-embedding-3-small"
	Dims    int      // requested output dimensionality (MRL); 0 = provider default
	Inputs  []string // batch, caller guarantees <= 100
}

// Embedder produces one vector per input, in input order. Implementations
// must return an error when the API responds with a different count.
type Embedder interface {
	ID() string
	Embed(ctx context.Context, req EmbedRequest) ([][]float32, error)
}

// EmbedderSet routes "<provider>/<model>" ids to embedders.
type EmbedderSet map[string]Embedder

func (s EmbedderSet) For(modelID string) (Embedder, error) {
	providerID, _, err := modelid.Split(modelID)
	if err != nil {
		return nil, err
	}
	embedder, ok := s[providerID]
	if !ok {
		return nil, fmt.Errorf("llmruntime: no embedder registered for %q", providerID)
	}
	return embedder, nil
}
