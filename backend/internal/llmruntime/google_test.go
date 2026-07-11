package llmruntime

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestGoogleChatStream(t *testing.T) {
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
				`{"candidates":[{"content":{"parts":[{"text":"Hol"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":"a"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":9,"candidatesTokenCount":2}}`,
			},
			wantEvents: []StreamEvent{
				{Type: "text_delta", Delta: "Hol"},
				{Type: "text_delta", Delta: "a"},
			},
			wantParts:  []Part{{Type: "text", Text: "Hola"}},
			wantStop:   "end_turn",
			wantInput:  9,
			wantOutput: 2,
		},
		{
			name: "function call synthesizes id from name",
			lines: []string{
				`{"candidates":[{"content":{"parts":[{"functionCall":{"name":"get_weather","args":{"city":"BA"}}}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":15,"candidatesTokenCount":6}}`,
			},
			wantEvents: []StreamEvent{
				{Type: "tool_use_start", ToolUseID: "get_weather", ToolName: "get_weather"},
			},
			wantParts: []Part{
				{Type: "tool_use", ID: "get_weather", Name: "get_weather", Input: json.RawMessage(`{"city":"BA"}`)},
			},
			wantStop:   "tool_use",
			wantInput:  15,
			wantOutput: 6,
		},
		{
			name: "text plus function call",
			lines: []string{
				`{"candidates":[{"content":{"parts":[{"text":"checking "}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"functionCall":{"name":"ping","args":{}}}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":1}}`,
			},
			wantEvents: []StreamEvent{
				{Type: "text_delta", Delta: "checking "},
				{Type: "tool_use_start", ToolUseID: "ping", ToolName: "ping"},
			},
			wantParts: []Part{
				{Type: "text", Text: "checking "},
				{Type: "tool_use", ID: "ping", Name: "ping", Input: json.RawMessage(`{}`)},
			},
			wantStop:   "tool_use",
			wantInput:  4,
			wantOutput: 1,
		},
		{
			name: "max tokens finish reason",
			lines: []string{
				`{"candidates":[{"content":{"parts":[{"text":"trunc"}]},"finishReason":"MAX_TOKENS"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":1}}`,
			},
			wantEvents: []StreamEvent{{Type: "text_delta", Delta: "trunc"}},
			wantParts:  []Part{{Type: "text", Text: "trunc"}},
			wantStop:   "max_tokens",
			wantInput:  3,
			wantOutput: 1,
		},
	}

	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			server, _ := newSSEServer(t, testCase.lines)
			// Exercise env-based construction alongside streaming.
			t.Setenv("GOOGLE_GENAI_BASE_URL", server.URL)
			t.Setenv("GOOGLE_API_KEY", "test-key")
			provider := NewGoogleProvider()

			var events []StreamEvent
			result, err := provider.Chat(context.Background(), ChatRequest{
				ModelID:  "google/gemini-test",
				Messages: []Message{{Role: "user", Parts: []Part{{Type: "text", Text: "hola"}}}},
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

func TestGoogleRequestMapping(t *testing.T) {
	server, captured := newSSEServer(t, []string{
		`{"candidates":[{"content":{"parts":[{"text":"ok"}]},"finishReason":"STOP"}]}`,
	})
	provider := &GoogleProvider{baseURL: server.URL, apiKey: "gk", client: server.Client()}

	temperature := 0.7
	_, err := provider.Chat(context.Background(), ChatRequest{
		ModelID:     "google/gemini-test",
		System:      "be nice",
		Temperature: &temperature,
		MaxTokens:   128,
		Tools: []ToolDef{{
			Name:        "lookup",
			Description: "look things up",
			InputSchema: json.RawMessage(`{"type":"object","properties":{"q":{"type":"string"}}}`),
		}},
		Messages: []Message{
			{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}},
			{Role: "assistant", Parts: []Part{
				{Type: "text", Text: "checking"},
				{Type: "tool_use", ID: "lookup", Name: "lookup", Input: json.RawMessage(`{"q":"x"}`)},
			}},
			{Role: "tool", Parts: []Part{
				{Type: "tool_result", ToolUseID: "lookup", Name: "lookup", Content: json.RawMessage(`{"answer":42}`)},
			}},
		},
	}, nil)
	if err != nil {
		t.Fatalf("Chat: %v", err)
	}

	if captured.path != "/models/gemini-test:streamGenerateContent" {
		t.Errorf("path = %q, want /models/gemini-test:streamGenerateContent", captured.path)
	}
	if got := captured.query.Get("alt"); got != "sse" {
		t.Errorf("alt query = %q, want sse", got)
	}
	if got := captured.header.Get("x-goog-api-key"); got != "gk" {
		t.Errorf("x-goog-api-key = %q, want gk", got)
	}
	if got := captured.header.Get("Content-Type"); got != "application/json" {
		t.Errorf("Content-Type = %q, want application/json", got)
	}

	var body struct {
		SystemInstruction struct {
			Parts []map[string]any `json:"parts"`
		} `json:"systemInstruction"`
		Contents []struct {
			Role  string           `json:"role"`
			Parts []map[string]any `json:"parts"`
		} `json:"contents"`
		Tools []struct {
			FunctionDeclarations []map[string]any `json:"functionDeclarations"`
		} `json:"tools"`
		GenerationConfig struct {
			Temperature     float64 `json:"temperature"`
			MaxOutputTokens int     `json:"maxOutputTokens"`
		} `json:"generationConfig"`
	}
	if err := json.Unmarshal(captured.body, &body); err != nil {
		t.Fatalf("decode captured body: %v", err)
	}

	if len(body.SystemInstruction.Parts) != 1 || body.SystemInstruction.Parts[0]["text"] != "be nice" {
		t.Errorf("systemInstruction = %+v", body.SystemInstruction)
	}
	if body.GenerationConfig.Temperature != 0.7 || body.GenerationConfig.MaxOutputTokens != 128 {
		t.Errorf("generationConfig = %+v", body.GenerationConfig)
	}

	if len(body.Tools) != 1 || len(body.Tools[0].FunctionDeclarations) != 1 {
		t.Fatalf("tools = %+v, want one tool with one declaration", body.Tools)
	}
	declaration := body.Tools[0].FunctionDeclarations[0]
	if declaration["name"] != "lookup" || declaration["description"] != "look things up" {
		t.Errorf("declaration = %+v", declaration)
	}
	parameters := declaration["parameters"].(map[string]any)
	if parameters["type"] != "object" {
		t.Errorf("declaration parameters = %+v", parameters)
	}

	if len(body.Contents) != 3 {
		t.Fatalf("contents count = %d, want 3", len(body.Contents))
	}
	if body.Contents[0].Role != "user" || body.Contents[0].Parts[0]["text"] != "hi" {
		t.Errorf("contents[0] = %+v", body.Contents[0])
	}
	if body.Contents[1].Role != "model" || len(body.Contents[1].Parts) != 2 {
		t.Fatalf("contents[1] = %+v, want model role with 2 parts", body.Contents[1])
	}
	if body.Contents[1].Parts[0]["text"] != "checking" {
		t.Errorf("contents[1].parts[0] = %+v", body.Contents[1].Parts[0])
	}
	functionCall := body.Contents[1].Parts[1]["functionCall"].(map[string]any)
	if functionCall["name"] != "lookup" {
		t.Errorf("functionCall = %+v", functionCall)
	}
	args := functionCall["args"].(map[string]any)
	if args["q"] != "x" {
		t.Errorf("functionCall args = %+v", args)
	}
	if body.Contents[2].Role != "user" || len(body.Contents[2].Parts) != 1 {
		t.Fatalf("contents[2] = %+v, want user role with 1 part", body.Contents[2])
	}
	functionResponse := body.Contents[2].Parts[0]["functionResponse"].(map[string]any)
	if functionResponse["name"] != "lookup" {
		t.Errorf("functionResponse name = %v, want lookup (from Part.Name)", functionResponse["name"])
	}
	response := functionResponse["response"].(map[string]any)
	result := response["result"].(map[string]any)
	if result["answer"] != float64(42) {
		t.Errorf("functionResponse result = %+v", result)
	}
}

func TestGoogleChatErrors(t *testing.T) {
	t.Run("upstream error includes status", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusBadRequest)
			fmt.Fprint(w, `{"error":{"message":"bad request"}}`)
		}))
		t.Cleanup(server.Close)
		provider := &GoogleProvider{baseURL: server.URL, apiKey: "gk", client: server.Client()}

		_, err := provider.Chat(context.Background(), ChatRequest{
			ModelID:  "google/gemini-test",
			Messages: []Message{{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}}},
		}, nil)
		if err == nil {
			t.Fatal("expected error, got nil")
		}
		if !strings.Contains(err.Error(), "400") || !strings.Contains(err.Error(), "bad request") {
			t.Errorf("error = %q, want it to contain 400 and the body", err)
		}
	})

	t.Run("missing API key", func(t *testing.T) {
		provider := &GoogleProvider{baseURL: "http://unused.invalid", client: &http.Client{}}
		_, err := provider.Chat(context.Background(), ChatRequest{ModelID: "google/gemini-test"}, nil)
		if err == nil {
			t.Fatal("expected error, got nil")
		}
		if !strings.Contains(err.Error(), "GOOGLE_API_KEY") {
			t.Errorf("error = %q, want it to mention GOOGLE_API_KEY", err)
		}
	})
}
