package llmruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// OpenAIEmbedder calls the OpenAI embeddings API (raw HTTP).
type OpenAIEmbedder struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

// NewOpenAIEmbedder reads OPENAI_API_KEY and OPENAI_BASE_URL from the
// environment. A missing key is reported by Embed, not here, so construction
// never fails.
func NewOpenAIEmbedder() *OpenAIEmbedder {
	return &OpenAIEmbedder{
		baseURL: getenvDefault("OPENAI_BASE_URL", "https://api.openai.com/v1"),
		apiKey:  os.Getenv("OPENAI_API_KEY"),
		client:  &http.Client{},
	}
}

func (e *OpenAIEmbedder) ID() string { return "openai" }

func (e *OpenAIEmbedder) Embed(ctx context.Context, req EmbedRequest) ([][]float32, error) {
	if e.apiKey == "" {
		return nil, fmt.Errorf("openai: OPENAI_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return nil, err
	}

	payload := map[string]any{
		"model":           model,
		"input":           req.Inputs,
		"encoding_format": "float",
	}
	if req.Dims > 0 {
		payload["dimensions"] = req.Dims
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("openai: encode embeddings request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, e.baseURL+"/embeddings", bytes.NewReader(encoded))
	if err != nil {
		return nil, fmt.Errorf("openai: build embeddings request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+e.apiKey)

	resp, err := e.client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("openai: embeddings request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	if err != nil {
		return nil, fmt.Errorf("openai: read embeddings response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var parsed struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(body, &parsed) == nil && parsed.Error.Message != "" {
			return nil, fmt.Errorf("openai: upstream returned %d: %s", resp.StatusCode, parsed.Error.Message)
		}
		return nil, fmt.Errorf("openai: upstream returned %d: %s", resp.StatusCode, truncate(string(body), 500))
	}

	var decoded struct {
		Data []struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &decoded); err != nil {
		return nil, fmt.Errorf("openai: decode embeddings response: %w", err)
	}
	if len(decoded.Data) != len(req.Inputs) {
		return nil, fmt.Errorf("openai: expected %d embeddings, got %d", len(req.Inputs), len(decoded.Data))
	}

	// Order by the returned index so vectors line up with inputs even if the
	// API responds out of order.
	vectors := make([][]float32, len(req.Inputs))
	for _, item := range decoded.Data {
		if item.Index < 0 || item.Index >= len(vectors) {
			return nil, fmt.Errorf("openai: embedding index %d out of range for %d inputs", item.Index, len(req.Inputs))
		}
		if vectors[item.Index] != nil {
			return nil, fmt.Errorf("openai: duplicate embedding index %d", item.Index)
		}
		vectors[item.Index] = item.Embedding
	}
	for i, vector := range vectors {
		if vector == nil {
			return nil, fmt.Errorf("openai: missing embedding for input %d", i)
		}
	}
	return vectors, nil
}
