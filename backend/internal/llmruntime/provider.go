// Package llmruntime is the multi-provider chat runtime: streaming +
// tool-use against Anthropic, OpenAI and Google with one neutral message
// shape. API keys come from the environment for now; the per-organization
// secret_ref path (architecture.md §6) is pending and logged in
// docs/DECISIONS-PENDING.md.
package llmruntime

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// Part is one typed chunk of a message — the same shape persisted in
// conversation_messages.content_json and documented in api-contracts.md.
type Part struct {
	Type string `json:"type"` // "text" | "tool_use" | "tool_result"

	// text
	Text string `json:"text,omitempty"`

	// tool_use
	ID    string          `json:"id,omitempty"`
	Name  string          `json:"name,omitempty"`
	Input json.RawMessage `json:"input,omitempty"`

	// tool_result
	ToolUseID string          `json:"toolUseId,omitempty"`
	Content   json.RawMessage `json:"content,omitempty"`
	IsError   bool            `json:"isError,omitempty"`
}

type Message struct {
	Role  string // "user" | "assistant" | "tool"
	Parts []Part
}

// ToolDef is the provider-neutral tool declaration; InputSchema is a JSON
// Schema object.
type ToolDef struct {
	Name        string
	Description string
	InputSchema json.RawMessage
}

type ChatRequest struct {
	ModelID     string // "<provider>/<model>"
	System      string
	Messages    []Message
	Tools       []ToolDef
	Temperature *float64
	MaxTokens   int // provider default when 0
}

// StreamEvent is emitted while the provider response streams.
type StreamEvent struct {
	Type      string // "text_delta" | "tool_use_start"
	Delta     string // text_delta
	ToolUseID string // tool_use_start
	ToolName  string // tool_use_start
}

// ChatResult is the completed assistant turn.
type ChatResult struct {
	Parts        []Part
	StopReason   string // "end_turn" | "tool_use" | "max_tokens" | provider-specific
	InputTokens  int
	OutputTokens int
}

// Provider streams one model response. Implementations must call onEvent
// synchronously as data arrives and return the fully-accumulated result.
// onEvent may be nil (non-streaming callers).
type Provider interface {
	ID() string
	Chat(ctx context.Context, req ChatRequest, onEvent func(StreamEvent)) (ChatResult, error)
}

// ProviderSet routes "<provider>/<model>" ids to providers.
type ProviderSet map[string]Provider

func (s ProviderSet) For(modelID string) (Provider, error) {
	providerID, _, err := SplitModelID(modelID)
	if err != nil {
		return nil, err
	}
	provider, ok := s[providerID]
	if !ok {
		return nil, fmt.Errorf("llmruntime: no provider registered for %q", providerID)
	}
	return provider, nil
}

// SplitModelID splits "anthropic/claude-sonnet-5" into provider and model.
func SplitModelID(modelID string) (provider string, model string, err error) {
	provider, model, found := strings.Cut(modelID, "/")
	if !found || provider == "" || model == "" {
		return "", "", fmt.Errorf("llmruntime: model id %q must be provider/model", modelID)
	}
	return provider, model, nil
}

// TextOf concatenates the text parts of a message — convenience for titles
// and logs.
func TextOf(parts []Part) string {
	var builder strings.Builder
	for _, part := range parts {
		if part.Type == "text" {
			builder.WriteString(part.Text)
		}
	}
	return builder.String()
}
