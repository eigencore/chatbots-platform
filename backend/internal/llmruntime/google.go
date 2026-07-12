package llmruntime

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// GoogleProvider streams via the Gemini streamGenerateContent API
// (raw HTTP + SSE).
//
// Google's API has no tool-call ids: functionCall parts carry only a name.
// When building tool_use Parts we synthesize the ID as the function name;
// callers correlate results by name + order. Correspondingly, the
// functionResponse `name` sent back must be the function name — the chat
// loop stores it in Part.Name of tool_result parts.
type GoogleProvider struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

// NewGoogleProvider reads GOOGLE_API_KEY and GOOGLE_GENAI_BASE_URL from the
// environment. A missing key is reported by Chat, not here, so construction
// never fails.
func NewGoogleProvider() *GoogleProvider {
	return &GoogleProvider{
		baseURL: getenvDefault("GOOGLE_GENAI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"),
		apiKey:  os.Getenv("GOOGLE_API_KEY"),
		// No client timeout: streams are long-lived and ctx governs cancellation.
		client: &http.Client{},
	}
}

func (p *GoogleProvider) ID() string { return "google" }

func (p *GoogleProvider) Chat(ctx context.Context, req ChatRequest, onEvent func(StreamEvent)) (ChatResult, error) {
	if p.apiKey == "" {
		return ChatResult{}, fmt.Errorf("google: GOOGLE_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ChatResult{}, err
	}

	contents, err := googleContents(req.Messages)
	if err != nil {
		return ChatResult{}, err
	}
	payload := map[string]any{"contents": contents}
	if req.System != "" {
		payload["systemInstruction"] = map[string]any{
			"parts": []any{map[string]any{"text": req.System}},
		}
	}
	if len(req.Tools) > 0 {
		declarations := make([]map[string]any, 0, len(req.Tools))
		for _, tool := range req.Tools {
			declaration := map[string]any{"name": tool.Name, "description": tool.Description}
			if len(tool.InputSchema) > 0 {
				declaration["parameters"] = json.RawMessage(tool.InputSchema)
			}
			declarations = append(declarations, declaration)
		}
		payload["tools"] = []any{map[string]any{"functionDeclarations": declarations}}
	}
	generationConfig := map[string]any{}
	if req.Temperature != nil {
		generationConfig["temperature"] = *req.Temperature
	}
	if req.MaxTokens > 0 {
		generationConfig["maxOutputTokens"] = req.MaxTokens
	}
	if len(generationConfig) > 0 {
		payload["generationConfig"] = generationConfig
	}

	encoded, err := json.Marshal(payload)
	if err != nil {
		return ChatResult{}, fmt.Errorf("google: encode request: %w", err)
	}
	endpoint := fmt.Sprintf("%s/models/%s:streamGenerateContent?alt=sse", p.baseURL, url.PathEscape(model))
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		return ChatResult{}, fmt.Errorf("google: build request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream")
	httpReq.Header.Set("x-goog-api-key", p.apiKey)

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return ChatResult{}, fmt.Errorf("google: request failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		return ChatResult{}, &ProviderError{
			Provider: "google", Status: resp.StatusCode,
			RetryAfter: retryAfterFromResponse(resp), Message: truncate(string(body), 500),
		}
	}

	return googleParseStream(resp.Body, onEvent)
}

type googleChunk struct {
	Candidates []struct {
		Content struct {
			Parts []struct {
				Text         string `json:"text"`
				FunctionCall *struct {
					Name string          `json:"name"`
					Args json.RawMessage `json:"args"`
				} `json:"functionCall"`
			} `json:"parts"`
		} `json:"content"`
		FinishReason string `json:"finishReason"`
	} `json:"candidates"`
	UsageMetadata *struct {
		PromptTokenCount     int `json:"promptTokenCount"`
		CandidatesTokenCount int `json:"candidatesTokenCount"`
	} `json:"usageMetadata"`
}

func googleParseStream(body io.Reader, onEvent func(StreamEvent)) (ChatResult, error) {
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 0, 64<<10), 1<<20)

	var text strings.Builder
	var toolParts []Part
	finishReason := ""
	inputTokens, outputTokens := 0, 0

	for scanner.Scan() {
		data, ok := strings.CutPrefix(scanner.Text(), "data:")
		if !ok {
			continue
		}
		data = strings.TrimSpace(data)
		if data == "" {
			continue
		}
		var chunk googleChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return ChatResult{}, fmt.Errorf("google: decode stream chunk: %w", err)
		}
		if chunk.UsageMetadata != nil {
			inputTokens = chunk.UsageMetadata.PromptTokenCount
			outputTokens = chunk.UsageMetadata.CandidatesTokenCount
		}
		if len(chunk.Candidates) == 0 {
			continue
		}
		candidate := chunk.Candidates[0]
		if candidate.FinishReason != "" {
			finishReason = candidate.FinishReason
		}
		for _, part := range candidate.Content.Parts {
			if part.Text != "" {
				text.WriteString(part.Text)
				if onEvent != nil {
					onEvent(StreamEvent{Type: "text_delta", Delta: part.Text})
				}
			}
			if part.FunctionCall != nil {
				input := part.FunctionCall.Args
				if len(input) == 0 {
					input = json.RawMessage("{}")
				}
				// Synthesized ID: Google has no tool-call ids, so ID = name.
				toolParts = append(toolParts, Part{
					Type: "tool_use", ID: part.FunctionCall.Name, Name: part.FunctionCall.Name,
					Input: input,
				})
				if onEvent != nil {
					onEvent(StreamEvent{
						Type: "tool_use_start", ToolUseID: part.FunctionCall.Name, ToolName: part.FunctionCall.Name,
					})
				}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return ChatResult{}, fmt.Errorf("google: read stream: %w", err)
	}

	result := ChatResult{
		StopReason:   googleStopReason(finishReason, len(toolParts) > 0),
		InputTokens:  inputTokens,
		OutputTokens: outputTokens,
	}
	if text.Len() > 0 {
		result.Parts = append(result.Parts, Part{Type: "text", Text: text.String()})
	}
	result.Parts = append(result.Parts, toolParts...)
	return result, nil
}

func googleContents(messages []Message) ([]map[string]any, error) {
	out := make([]map[string]any, 0, len(messages))
	for _, message := range messages {
		switch message.Role {
		case "user":
			out = append(out, map[string]any{
				"role":  "user",
				"parts": []any{map[string]any{"text": TextOf(message.Parts)}},
			})
		case "assistant":
			var parts []any
			for _, part := range message.Parts {
				switch part.Type {
				case "text":
					if part.Text != "" {
						parts = append(parts, map[string]any{"text": part.Text})
					}
				case "tool_use":
					var args any
					if len(part.Input) > 0 {
						if err := json.Unmarshal(part.Input, &args); err != nil {
							return nil, fmt.Errorf("google: tool_use input for %q: %w", part.Name, err)
						}
					}
					if args == nil {
						args = map[string]any{}
					}
					parts = append(parts, map[string]any{
						"functionCall": map[string]any{"name": part.Name, "args": args},
					})
				default:
					return nil, fmt.Errorf("google: unsupported assistant part type %q", part.Type)
				}
			}
			out = append(out, map[string]any{"role": "model", "parts": parts})
		case "tool":
			var parts []any
			for _, part := range message.Parts {
				if part.Type != "tool_result" {
					continue
				}
				// functionResponse.name must be the function name; the chat
				// loop stores it in Part.Name. Fall back to the ToolUseID,
				// which for Google is the synthesized name anyway.
				name := part.Name
				if name == "" {
					name = part.ToolUseID
				}
				var resultValue any
				if len(part.Content) > 0 {
					if err := json.Unmarshal(part.Content, &resultValue); err != nil {
						resultValue = string(part.Content)
					}
				}
				parts = append(parts, map[string]any{
					"functionResponse": map[string]any{
						"name":     name,
						"response": map[string]any{"result": resultValue},
					},
				})
			}
			out = append(out, map[string]any{"role": "user", "parts": parts})
		default:
			return nil, fmt.Errorf("google: unsupported role %q", message.Role)
		}
	}
	return out, nil
}

func googleStopReason(reason string, hasToolUse bool) string {
	switch reason {
	case "STOP":
		if hasToolUse {
			return "tool_use"
		}
		return "end_turn"
	case "MAX_TOKENS":
		return "max_tokens"
	default:
		return reason
	}
}
