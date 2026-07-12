package llmruntime

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// GoogleEmbedder calls the Gemini batchEmbedContents API (raw HTTP).
type GoogleEmbedder struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

// NewGoogleEmbedder reads GOOGLE_API_KEY and GOOGLE_GENAI_BASE_URL from the
// environment. A missing key is reported by Embed, not here, so construction
// never fails.
func NewGoogleEmbedder() *GoogleEmbedder {
	return &GoogleEmbedder{
		baseURL: getenvDefault("GOOGLE_GENAI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"),
		apiKey:  os.Getenv("GOOGLE_API_KEY"),
		client:  &http.Client{},
	}
}

func (e *GoogleEmbedder) ID() string { return "google" }

func (e *GoogleEmbedder) Embed(ctx context.Context, req EmbedRequest) ([][]float32, error) {
	if e.apiKey == "" {
		return nil, fmt.Errorf("google: GOOGLE_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return nil, err
	}

	requests := make([]map[string]any, 0, len(req.Inputs))
	for _, input := range req.Inputs {
		entry := map[string]any{
			"model": "models/" + model,
			"content": map[string]any{
				"parts": []any{map[string]any{"text": input}},
			},
		}
		if req.Dims > 0 {
			entry["outputDimensionality"] = req.Dims
		}
		requests = append(requests, entry)
	}
	encoded, err := json.Marshal(map[string]any{"requests": requests})
	if err != nil {
		return nil, fmt.Errorf("google: encode embeddings request: %w", err)
	}

	endpoint := fmt.Sprintf("%s/models/%s:batchEmbedContents", e.baseURL, url.PathEscape(model))
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		return nil, fmt.Errorf("google: build embeddings request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", e.apiKey)

	resp, err := e.client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("google: embeddings request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	if err != nil {
		return nil, fmt.Errorf("google: read embeddings response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google: upstream returned %d: %s", resp.StatusCode, truncate(string(body), 500))
	}

	var decoded struct {
		Embeddings []struct {
			Values []float32 `json:"values"`
		} `json:"embeddings"`
	}
	if err := json.Unmarshal(body, &decoded); err != nil {
		return nil, fmt.Errorf("google: decode embeddings response: %w", err)
	}
	if len(decoded.Embeddings) != len(req.Inputs) {
		return nil, fmt.Errorf("google: expected %d embeddings, got %d", len(req.Inputs), len(decoded.Embeddings))
	}

	// batchEmbedContents responds in request order.
	vectors := make([][]float32, len(req.Inputs))
	for i, item := range decoded.Embeddings {
		vectors[i] = item.Values
	}
	return vectors, nil
}
