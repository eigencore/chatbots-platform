package ocrexec

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// OpenAIProvider extracts via the Chat Completions API with
// response_format json_schema (strict structured output).
type OpenAIProvider struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

func NewOpenAIProvider() *OpenAIProvider {
	return &OpenAIProvider{
		baseURL: getenvDefault("OPENAI_BASE_URL", "https://api.openai.com/v1"),
		apiKey:  os.Getenv("OPENAI_API_KEY"),
		client:  &http.Client{Timeout: 120 * time.Second},
	}
}

func (p *OpenAIProvider) ID() string { return "openai" }

func (p *OpenAIProvider) Extract(ctx context.Context, req ExtractRequest) (ExtractResult, error) {
	if p.apiKey == "" {
		return ExtractResult{}, fmt.Errorf("openai: OPENAI_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ExtractResult{}, err
	}

	payload := map[string]any{
		"model": model,
		"messages": []any{
			map[string]any{
				"role": "user",
				"content": []any{
					map[string]any{"type": "image_url", "image_url": map[string]any{
						"url": fmt.Sprintf("data:%s;base64,%s", req.ImageMediaType, req.ImageBase64),
					}},
					map[string]any{"type": "text", "text": req.Prompt},
				},
			},
		},
		"response_format": map[string]any{
			"type": "json_schema",
			"json_schema": map[string]any{
				"name":   "extraction",
				"strict": true,
				"schema": json.RawMessage(req.Schema),
			},
		},
	}

	var response struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
				Refusal string `json:"refusal"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
	}
	if err := p.post(ctx, "/chat/completions", payload, &response); err != nil {
		return ExtractResult{}, err
	}
	if len(response.Choices) == 0 {
		return ExtractResult{}, fmt.Errorf("openai: response contained no choices")
	}
	if refusal := response.Choices[0].Message.Refusal; refusal != "" {
		return ExtractResult{}, fmt.Errorf("openai: model refused: %s", refusal)
	}
	content := response.Choices[0].Message.Content
	if !json.Valid([]byte(content)) {
		return ExtractResult{}, fmt.Errorf("openai: response is not valid JSON")
	}
	return ExtractResult{
		OutputJSON:   json.RawMessage(content),
		InputTokens:  response.Usage.PromptTokens,
		OutputTokens: response.Usage.CompletionTokens,
	}, nil
}

func (p *OpenAIProvider) post(ctx context.Context, path string, payload any, out any) error {
	encoded, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("openai: encode request: %w", err)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+path, bytes.NewReader(encoded))
	if err != nil {
		return fmt.Errorf("openai: build request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+p.apiKey)

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("openai: request failed: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return fmt.Errorf("openai: read response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("openai: upstream returned %d: %s", resp.StatusCode, truncate(string(body), 300))
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("openai: decode response: %w", err)
	}
	return nil
}

func getenvDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
