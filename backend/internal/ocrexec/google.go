package ocrexec

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// GoogleProvider extracts via the Gemini generateContent API with
// response_json_schema structured output.
type GoogleProvider struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

func NewGoogleProvider() *GoogleProvider {
	return &GoogleProvider{
		baseURL: getenvDefault("GOOGLE_GENAI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"),
		apiKey:  os.Getenv("GOOGLE_API_KEY"),
		client:  &http.Client{Timeout: 120 * time.Second},
	}
}

func (p *GoogleProvider) ID() string { return "google" }

func (p *GoogleProvider) Extract(ctx context.Context, req ExtractRequest) (ExtractResult, error) {
	if p.apiKey == "" {
		return ExtractResult{}, fmt.Errorf("google: GOOGLE_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ExtractResult{}, err
	}

	payload := map[string]any{
		"contents": []any{
			map[string]any{
				"parts": []any{
					map[string]any{"inline_data": map[string]any{
						"mime_type": req.ImageMediaType,
						"data":      req.ImageBase64,
					}},
					map[string]any{"text": req.Prompt},
				},
			},
		},
		"generationConfig": map[string]any{
			"response_mime_type":   "application/json",
			"response_json_schema": json.RawMessage(req.Schema),
		},
	}

	encoded, err := json.Marshal(payload)
	if err != nil {
		return ExtractResult{}, fmt.Errorf("google: encode request: %w", err)
	}
	endpoint := fmt.Sprintf("%s/models/%s:generateContent", p.baseURL, url.PathEscape(model))
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		return ExtractResult{}, fmt.Errorf("google: build request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", p.apiKey)

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return ExtractResult{}, fmt.Errorf("google: request failed: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return ExtractResult{}, fmt.Errorf("google: read response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return ExtractResult{}, fmt.Errorf("google: upstream returned %d: %s", resp.StatusCode, truncate(string(body), 300))
	}

	var response struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
		UsageMetadata struct {
			PromptTokenCount     int `json:"promptTokenCount"`
			CandidatesTokenCount int `json:"candidatesTokenCount"`
		} `json:"usageMetadata"`
	}
	if err := json.Unmarshal(body, &response); err != nil {
		return ExtractResult{}, fmt.Errorf("google: decode response: %w", err)
	}
	if len(response.Candidates) == 0 || len(response.Candidates[0].Content.Parts) == 0 {
		return ExtractResult{}, fmt.Errorf("google: response contained no candidates")
	}
	text := response.Candidates[0].Content.Parts[0].Text
	if !json.Valid([]byte(text)) {
		return ExtractResult{}, fmt.Errorf("google: response is not valid JSON")
	}
	return ExtractResult{
		OutputJSON:   json.RawMessage(text),
		InputTokens:  response.UsageMetadata.PromptTokenCount,
		OutputTokens: response.UsageMetadata.CandidatesTokenCount,
	}, nil
}
