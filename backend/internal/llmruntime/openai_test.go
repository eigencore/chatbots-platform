package llmruntime

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"testing"
)

// capturedRequest records what the fake upstream received.
type capturedRequest struct {
	body   []byte
	path   string
	query  url.Values
	header http.Header
}

// newSSEServer serves each line as one "data: <line>" SSE event and records
// the request. Shared by the OpenAI and Google provider tests.
func newSSEServer(t *testing.T, lines []string) (*httptest.Server, *capturedRequest) {
	t.Helper()
	captured := &capturedRequest{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Errorf("read request body: %v", err)
		}
		captured.body = body
		captured.path = r.URL.Path
		captured.query = r.URL.Query()
		captured.header = r.Header.Clone()
		w.Header().Set("Content-Type", "text/event-stream")
		for _, line := range lines {
			fmt.Fprintf(w, "data: %s\n\n", line)
		}
	}))
	t.Cleanup(server.Close)
	return server, captured
}

func TestOpenAIChatStream(t *testing.T) {
	cases := []struct {
		name       string
		lines      []string
		wantEvents []StreamEvent
		wantParts  []Part
		wantStop   string
		wantInput  int
		wantOutput int
	}{
		{
			name: "text only",
			lines: []string{
				`{"choices":[{"delta":{"content":"Hel"}}]}`,
				`{"choices":[{"delta":{"content":"lo"}}]}`,
				`{"choices":[{"delta":{},"finish_reason":"stop"}]}`,
				`{"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3}}`,
				`[DONE]`,
			},
			wantEvents: []StreamEvent{
				{Type: "text_delta", Delta: "Hel"},
				{Type: "text_delta", Delta: "lo"},
			},
			wantParts:  []Part{{Type: "text", Text: "Hello"}},
			wantStop:   "end_turn",
			wantInput:  12,
			wantOutput: 3,
		},
		{
			name: "tool call with accumulated arguments",
			lines: []string{
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_weather","arguments":""}}]}}]}`,
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"city\":"}}]}}]}`,
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"BA\"}"}}]}}]}`,
				`{"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
				`{"choices":[],"usage":{"prompt_tokens":20,"completion_tokens":8}}`,
				`[DONE]`,
			},
			wantEvents: []StreamEvent{
				{Type: "tool_use_start", ToolUseID: "call_1", ToolName: "get_weather"},
			},
			wantParts: []Part{
				{Type: "tool_use", ID: "call_1", Name: "get_weather", Input: json.RawMessage(`{"city":"BA"}`)},
			},
			wantStop:   "tool_use",
			wantInput:  20,
			wantOutput: 8,
		},
		{
			name: "empty arguments default to empty object",
			lines: []string{
				`{"choices":[{"delta":{"content":"checking "}}]}`,
				`{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_9","function":{"name":"ping","arguments":""}}]}}]}`,
				`{"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
				`{"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}`,
				`[DONE]`,
			},
			wantEvents: []StreamEvent{
				{Type: "text_delta", Delta: "checking "},
				{Type: "tool_use_start", ToolUseID: "call_9", ToolName: "ping"},
			},
			wantParts: []Part{
				{Type: "text", Text: "checking "},
				{Type: "tool_use", ID: "call_9", Name: "ping", Input: json.RawMessage(`{}`)},
			},
			wantStop:   "tool_use",
			wantInput:  5,
			wantOutput: 2,
		},
		{
			name: "length finish reason maps to max_tokens",
			lines: []string{
				`{"choices":[{"delta":{"content":"trunc"}}]}`,
				`{"choices":[{"delta":{},"finish_reason":"length"}]}`,
				`[DONE]`,
			},
			wantEvents: []StreamEvent{{Type: "text_delta", Delta: "trunc"}},
			wantParts:  []Part{{Type: "text", Text: "trunc"}},
			wantStop:   "max_tokens",
		},
	}

	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			server, _ := newSSEServer(t, testCase.lines)
			// Exercise env-based construction alongside streaming.
			t.Setenv("OPENAI_BASE_URL", server.URL)
			t.Setenv("OPENAI_API_KEY", "test-key")
			provider := NewOpenAIProvider()

			var events []StreamEvent
			result, err := provider.Chat(context.Background(), ChatRequest{
				ModelID:  "openai/gpt-test",
				Messages: []Message{{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}}},
			}, func(event StreamEvent) { events = append(events, event) })
			if err != nil {
				t.Fatalf("Chat: %v", err)
			}
			if !reflect.DeepEqual(events, testCase.wantEvents) {
				t.Errorf("events = %+v, want %+v", events, testCase.wantEvents)
			}
			if !reflect.DeepEqual(result.Parts, testCase.wantParts) {
				t.Errorf("parts = %+v, want %+v", result.Parts, testCase.wantParts)
			}
			if result.StopReason != testCase.wantStop {
				t.Errorf("stop reason = %q, want %q", result.StopReason, testCase.wantStop)
			}
			if result.InputTokens != testCase.wantInput || result.OutputTokens != testCase.wantOutput {
				t.Errorf("usage = %d/%d, want %d/%d",
					result.InputTokens, result.OutputTokens, testCase.wantInput, testCase.wantOutput)
			}
		})
	}
}

func TestOpenAIRequestMapping(t *testing.T) {
	server, captured := newSSEServer(t, []string{
		`{"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}`,
		`[DONE]`,
	})
	provider := &OpenAIProvider{baseURL: server.URL, apiKey: "k", client: server.Client()}

	temperature := 0.3
	_, err := provider.Chat(context.Background(), ChatRequest{
		ModelID:     "openai/gpt-test",
		System:      "be nice",
		Temperature: &temperature,
		MaxTokens:   256,
		Tools: []ToolDef{{
			Name:        "lookup",
			Description: "look things up",
			InputSchema: json.RawMessage(`{"type":"object","properties":{"q":{"type":"string"}}}`),
		}},
		Messages: []Message{
			{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}},
			{Role: "assistant", Parts: []Part{
				{Type: "text", Text: "checking"},
				{Type: "tool_use", ID: "call_1", Name: "lookup", Input: json.RawMessage(`{"q":"x"}`)},
			}},
			{Role: "tool", Parts: []Part{
				{Type: "tool_result", ToolUseID: "call_1", Name: "lookup", Content: json.RawMessage(`{"answer":42}`)},
			}},
		},
	}, nil)
	if err != nil {
		t.Fatalf("Chat: %v", err)
	}

	if captured.path != "/chat/completions" {
		t.Errorf("path = %q, want /chat/completions", captured.path)
	}
	if got := captured.header.Get("Authorization"); got != "Bearer k" {
		t.Errorf("Authorization = %q, want Bearer k", got)
	}
	if got := captured.header.Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got)
	}

	var body struct {
		Model         string  `json:"model"`
		Stream        bool    `json:"stream"`
		Temperature   float64 `json:"temperature"`
		MaxTokens     int     `json:"max_completion_tokens"`
		StreamOptions struct {
			IncludeUsage bool `json:"include_usage"`
		} `json:"stream_options"`
		Tools    []map[string]any `json:"tools"`
		Messages []map[string]any `json:"messages"`
	}
	if err := json.Unmarshal(captured.body, &body); err != nil {
		t.Fatalf("decode captured body: %v", err)
	}
	if body.Model != "gpt-test" {
		t.Errorf("model = %q, want gpt-test", body.Model)
	}
	if !body.Stream || !body.StreamOptions.IncludeUsage {
		t.Errorf("stream = %v, include_usage = %v, want both true", body.Stream, body.StreamOptions.IncludeUsage)
	}
	if body.Temperature != 0.3 {
		t.Errorf("temperature = %v, want 0.3", body.Temperature)
	}
	if body.MaxTokens != 256 {
		t.Errorf("max_completion_tokens = %d, want 256", body.MaxTokens)
	}

	if len(body.Tools) != 1 {
		t.Fatalf("tools count = %d, want 1", len(body.Tools))
	}
	if got := body.Tools[0]["type"]; got != "function" {
		t.Errorf("tool type = %v, want function", got)
	}
	function := body.Tools[0]["function"].(map[string]any)
	if function["name"] != "lookup" || function["description"] != "look things up" {
		t.Errorf("tool function = %+v", function)
	}
	parameters := function["parameters"].(map[string]any)
	if parameters["type"] != "object" {
		t.Errorf("tool parameters = %+v", parameters)
	}

	if len(body.Messages) != 4 {
		t.Fatalf("messages count = %d, want 4 (system, user, assistant, tool)", len(body.Messages))
	}
	if body.Messages[0]["role"] != "system" || body.Messages[0]["content"] != "be nice" {
		t.Errorf("system message = %+v", body.Messages[0])
	}
	if body.Messages[1]["role"] != "user" || body.Messages[1]["content"] != "hi" {
		t.Errorf("user message = %+v", body.Messages[1])
	}
	assistant := body.Messages[2]
	if assistant["role"] != "assistant" || assistant["content"] != "checking" {
		t.Errorf("assistant message = %+v", assistant)
	}
	toolCalls := assistant["tool_calls"].([]any)
	if len(toolCalls) != 1 {
		t.Fatalf("tool_calls count = %d, want 1", len(toolCalls))
	}
	toolCall := toolCalls[0].(map[string]any)
	if toolCall["id"] != "call_1" || toolCall["type"] != "function" {
		t.Errorf("tool_call = %+v", toolCall)
	}
	callFunction := toolCall["function"].(map[string]any)
	if callFunction["name"] != "lookup" || callFunction["arguments"] != `{"q":"x"}` {
		t.Errorf("tool_call function = %+v", callFunction)
	}
	toolMessage := body.Messages[3]
	if toolMessage["role"] != "tool" || toolMessage["tool_call_id"] != "call_1" || toolMessage["content"] != `{"answer":42}` {
		t.Errorf("tool message = %+v", toolMessage)
	}
}

func TestOpenAIChatErrors(t *testing.T) {
	t.Run("upstream error includes status and message", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
			fmt.Fprint(w, `{"error":{"message":"boom"}}`)
		}))
		t.Cleanup(server.Close)
		provider := &OpenAIProvider{baseURL: server.URL, apiKey: "k", client: server.Client()}

		_, err := provider.Chat(context.Background(), ChatRequest{
			ModelID:  "openai/gpt-test",
			Messages: []Message{{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}}},
		}, nil)
		if err == nil {
			t.Fatal("expected error, got nil")
		}
		if !strings.Contains(err.Error(), "500") || !strings.Contains(err.Error(), "boom") {
			t.Errorf("error = %q, want it to contain 500 and boom", err)
		}
	})

	t.Run("missing API key", func(t *testing.T) {
		provider := &OpenAIProvider{baseURL: "http://unused.invalid", client: &http.Client{}}
		_, err := provider.Chat(context.Background(), ChatRequest{ModelID: "openai/gpt-test"}, nil)
		if err == nil {
			t.Fatal("expected error, got nil")
		}
		if !strings.Contains(err.Error(), "OPENAI_API_KEY") {
			t.Errorf("error = %q, want it to mention OPENAI_API_KEY", err)
		}
	})
}
