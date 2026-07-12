package llmruntime

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// OpenAIProvider streams via the Chat Completions API (raw HTTP + SSE).
type OpenAIProvider struct {
	baseURL string
	apiKey  string
	client  *http.Client
}

// NewOpenAIProvider reads OPENAI_API_KEY and OPENAI_BASE_URL from the
// environment. A missing key is reported by Chat, not here, so construction
// never fails.
func NewOpenAIProvider() *OpenAIProvider {
	return &OpenAIProvider{
		baseURL: getenvDefault("OPENAI_BASE_URL", "https://api.openai.com/v1"),
		apiKey:  os.Getenv("OPENAI_API_KEY"),
		// No client timeout: streams are long-lived and ctx governs cancellation.
		client: &http.Client{},
	}
}

func (p *OpenAIProvider) ID() string { return "openai" }

func (p *OpenAIProvider) Chat(ctx context.Context, req ChatRequest, onEvent func(StreamEvent)) (ChatResult, error) {
	if p.apiKey == "" {
		return ChatResult{}, fmt.Errorf("openai: OPENAI_API_KEY is not configured")
	}
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ChatResult{}, err
	}

	messages, err := openaiMessages(req)
	if err != nil {
		return ChatResult{}, err
	}
	payload := map[string]any{
		"model":          model,
		"messages":       messages,
		"stream":         true,
		"stream_options": map[string]any{"include_usage": true},
	}
	if len(req.Tools) > 0 {
		tools := make([]map[string]any, 0, len(req.Tools))
		for _, tool := range req.Tools {
			function := map[string]any{"name": tool.Name, "description": tool.Description}
			if len(tool.InputSchema) > 0 {
				function["parameters"] = json.RawMessage(tool.InputSchema)
			}
			tools = append(tools, map[string]any{"type": "function", "function": function})
		}
		payload["tools"] = tools
	}
	if req.Temperature != nil {
		payload["temperature"] = *req.Temperature
	}
	if req.MaxTokens > 0 {
		payload["max_completion_tokens"] = req.MaxTokens
	}

	encoded, err := json.Marshal(payload)
	if err != nil {
		return ChatResult{}, fmt.Errorf("openai: encode request: %w", err)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.baseURL+"/chat/completions", bytes.NewReader(encoded))
	if err != nil {
		return ChatResult{}, fmt.Errorf("openai: build request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream")
	httpReq.Header.Set("Authorization", "Bearer "+p.apiKey)

	resp, err := p.client.Do(httpReq)
	if err != nil {
		return ChatResult{}, fmt.Errorf("openai: request failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		message := truncate(string(body), 500)
		var parsed struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(body, &parsed) == nil && parsed.Error.Message != "" {
			message = parsed.Error.Message
		}
		return ChatResult{}, &ProviderError{
			Provider: "openai", Status: resp.StatusCode,
			RetryAfter: retryAfterFromResponse(resp), Message: message,
		}
	}

	return openaiParseStream(resp.Body, onEvent)
}

// openaiToolCall accumulates one streamed tool call across delta chunks.
type openaiToolCall struct {
	id        string
	name      string
	arguments strings.Builder
	started   bool
}

type openaiChunk struct {
	Choices []struct {
		Delta struct {
			Content   string `json:"content"`
			ToolCalls []struct {
				Index    int    `json:"index"`
				ID       string `json:"id"`
				Function struct {
					Name      string `json:"name"`
					Arguments string `json:"arguments"`
				} `json:"function"`
			} `json:"tool_calls"`
		} `json:"delta"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Usage *struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
	} `json:"usage"`
}

func openaiParseStream(body io.Reader, onEvent func(StreamEvent)) (ChatResult, error) {
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 0, 64<<10), 1<<20)

	var text strings.Builder
	toolCalls := map[int]*openaiToolCall{}
	var indexes []int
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
		if data == "[DONE]" {
			break
		}
		var chunk openaiChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			return ChatResult{}, fmt.Errorf("openai: decode stream chunk: %w", err)
		}
		if chunk.Usage != nil {
			inputTokens = chunk.Usage.PromptTokens
			outputTokens = chunk.Usage.CompletionTokens
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		choice := chunk.Choices[0]
		if choice.FinishReason != "" {
			finishReason = choice.FinishReason
		}
		if choice.Delta.Content != "" {
			text.WriteString(choice.Delta.Content)
			if onEvent != nil {
				onEvent(StreamEvent{Type: "text_delta", Delta: choice.Delta.Content})
			}
		}
		for _, delta := range choice.Delta.ToolCalls {
			call, ok := toolCalls[delta.Index]
			if !ok {
				call = &openaiToolCall{}
				toolCalls[delta.Index] = call
				indexes = append(indexes, delta.Index)
			}
			if delta.ID != "" {
				call.id = delta.ID
			}
			if delta.Function.Name != "" {
				call.name = delta.Function.Name
			}
			call.arguments.WriteString(delta.Function.Arguments)
			if !call.started && call.id != "" && call.name != "" {
				call.started = true
				if onEvent != nil {
					onEvent(StreamEvent{Type: "tool_use_start", ToolUseID: call.id, ToolName: call.name})
				}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return ChatResult{}, fmt.Errorf("openai: read stream: %w", err)
	}

	result := ChatResult{
		StopReason:   openaiStopReason(finishReason),
		InputTokens:  inputTokens,
		OutputTokens: outputTokens,
	}
	if text.Len() > 0 {
		result.Parts = append(result.Parts, Part{Type: "text", Text: text.String()})
	}
	sort.Ints(indexes)
	for _, index := range indexes {
		call := toolCalls[index]
		arguments := call.arguments.String()
		if arguments == "" {
			arguments = "{}"
		}
		result.Parts = append(result.Parts, Part{
			Type: "tool_use", ID: call.id, Name: call.name,
			Input: json.RawMessage(arguments),
		})
	}
	return result, nil
}

func openaiMessages(req ChatRequest) ([]map[string]any, error) {
	out := make([]map[string]any, 0, len(req.Messages)+1)
	if req.System != "" {
		out = append(out, map[string]any{"role": "system", "content": req.System})
	}
	for _, message := range req.Messages {
		switch message.Role {
		case "user":
			out = append(out, map[string]any{"role": "user", "content": TextOf(message.Parts)})
		case "assistant":
			entry := map[string]any{"role": "assistant"}
			if text := TextOf(message.Parts); text != "" {
				entry["content"] = text
			} else {
				entry["content"] = nil
			}
			var toolCalls []map[string]any
			for _, part := range message.Parts {
				if part.Type != "tool_use" {
					continue
				}
				arguments := string(part.Input)
				if arguments == "" {
					arguments = "{}"
				}
				toolCalls = append(toolCalls, map[string]any{
					"id":   part.ID,
					"type": "function",
					"function": map[string]any{
						"name":      part.Name,
						"arguments": arguments,
					},
				})
			}
			if len(toolCalls) > 0 {
				entry["tool_calls"] = toolCalls
			}
			out = append(out, entry)
		case "tool":
			for _, part := range message.Parts {
				if part.Type != "tool_result" {
					continue
				}
				out = append(out, map[string]any{
					"role":         "tool",
					"tool_call_id": part.ToolUseID,
					"content":      string(part.Content),
				})
			}
		default:
			return nil, fmt.Errorf("openai: unsupported role %q", message.Role)
		}
	}
	return out, nil
}

func openaiStopReason(reason string) string {
	switch reason {
	case "stop":
		return "end_turn"
	case "tool_calls":
		return "tool_use"
	case "length":
		return "max_tokens"
	default:
		return reason
	}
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
