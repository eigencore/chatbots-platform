package llmruntime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/anthropics/anthropic-sdk-go"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// AnthropicProvider streams via the official SDK's Messages API.
type AnthropicProvider struct {
	client anthropic.Client
}

// NewAnthropicProvider uses the SDK's default credential resolution
// (ANTHROPIC_API_KEY) — no key material handled here.
func NewAnthropicProvider() *AnthropicProvider {
	return &AnthropicProvider{client: anthropic.NewClient()}
}

func (p *AnthropicProvider) ID() string { return "anthropic" }

const anthropicDefaultMaxTokens = 4096

func (p *AnthropicProvider) Chat(ctx context.Context, req ChatRequest, onEvent func(StreamEvent)) (ChatResult, error) {
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ChatResult{}, err
	}

	maxTokens := req.MaxTokens
	if maxTokens <= 0 {
		maxTokens = anthropicDefaultMaxTokens
	}
	params := anthropic.MessageNewParams{
		Model:     anthropic.Model(model),
		MaxTokens: int64(maxTokens),
	}
	if req.System != "" {
		params.System = []anthropic.TextBlockParam{{Text: req.System}}
	}
	if req.Temperature != nil {
		params.Temperature = anthropic.Float(*req.Temperature)
	}

	tools, err := anthropicTools(req.Tools)
	if err != nil {
		return ChatResult{}, err
	}
	params.Tools = tools

	messages, err := anthropicMessages(req.Messages)
	if err != nil {
		return ChatResult{}, err
	}
	params.Messages = messages

	stream := p.client.Messages.NewStreaming(ctx, params)
	message := anthropic.Message{}
	for stream.Next() {
		event := stream.Current()
		if err := message.Accumulate(event); err != nil {
			return ChatResult{}, fmt.Errorf("anthropic: accumulate stream: %w", err)
		}
		if onEvent == nil {
			continue
		}
		switch eventVariant := event.AsAny().(type) {
		case anthropic.ContentBlockStartEvent:
			if block, ok := eventVariant.ContentBlock.AsAny().(anthropic.ToolUseBlock); ok {
				onEvent(StreamEvent{Type: "tool_use_start", ToolUseID: block.ID, ToolName: block.Name})
			}
		case anthropic.ContentBlockDeltaEvent:
			if delta, ok := eventVariant.Delta.AsAny().(anthropic.TextDelta); ok && delta.Text != "" {
				onEvent(StreamEvent{Type: "text_delta", Delta: delta.Text})
			}
		}
	}
	if err := stream.Err(); err != nil {
		var apiErr *anthropic.Error
		if errors.As(err, &apiErr) {
			return ChatResult{}, &ProviderError{
				Provider: "anthropic", Status: apiErr.StatusCode,
				RetryAfter: retryAfterFromResponse(apiErr.Response), Message: err.Error(),
				Err: err, // keep the SDK error reachable via errors.Is/As
			}
		}
		return ChatResult{}, fmt.Errorf("anthropic: %w", err)
	}

	result := ChatResult{
		StopReason:   anthropicStopReason(string(message.StopReason)),
		InputTokens:  int(message.Usage.InputTokens),
		OutputTokens: int(message.Usage.OutputTokens),
	}
	for _, block := range message.Content {
		switch variant := block.AsAny().(type) {
		case anthropic.TextBlock:
			result.Parts = append(result.Parts, Part{Type: "text", Text: variant.Text})
		case anthropic.ToolUseBlock:
			result.Parts = append(result.Parts, Part{
				Type: "tool_use", ID: variant.ID, Name: variant.Name,
				Input: json.RawMessage(variant.JSON.Input.Raw()),
			})
		}
	}
	return result, nil
}

func anthropicStopReason(reason string) string {
	// Anthropic's names are already our neutral names (end_turn, tool_use,
	// max_tokens, stop_sequence, refusal).
	return reason
}

func anthropicTools(tools []ToolDef) ([]anthropic.ToolUnionParam, error) {
	if len(tools) == 0 {
		return nil, nil
	}
	out := make([]anthropic.ToolUnionParam, 0, len(tools))
	for _, tool := range tools {
		var schema map[string]any
		if len(tool.InputSchema) > 0 {
			if err := json.Unmarshal(tool.InputSchema, &schema); err != nil {
				return nil, fmt.Errorf("anthropic: tool %q input schema: %w", tool.Name, err)
			}
		}
		properties, _ := schema["properties"].(map[string]any)
		inputSchema := anthropic.ToolInputSchemaParam{Properties: properties}
		if required, ok := schema["required"].([]any); ok {
			for _, value := range required {
				if s, ok := value.(string); ok {
					inputSchema.Required = append(inputSchema.Required, s)
				}
			}
		}
		out = append(out, anthropic.ToolUnionParam{OfTool: &anthropic.ToolParam{
			Name:        tool.Name,
			Description: anthropic.String(tool.Description),
			InputSchema: inputSchema,
		}})
	}
	return out, nil
}

func anthropicMessages(messages []Message) ([]anthropic.MessageParam, error) {
	out := make([]anthropic.MessageParam, 0, len(messages))
	for _, message := range messages {
		blocks := make([]anthropic.ContentBlockParamUnion, 0, len(message.Parts))
		for _, part := range message.Parts {
			switch part.Type {
			case "text":
				blocks = append(blocks, anthropic.NewTextBlock(part.Text))
			case "tool_use":
				var input any
				if len(part.Input) > 0 {
					if err := json.Unmarshal(part.Input, &input); err != nil {
						return nil, fmt.Errorf("anthropic: tool_use input: %w", err)
					}
				}
				blocks = append(blocks, anthropic.NewToolUseBlock(part.ID, input, part.Name))
			case "tool_result":
				blocks = append(blocks, anthropic.NewToolResultBlock(part.ToolUseID, string(part.Content), part.IsError))
			default:
				return nil, fmt.Errorf("anthropic: unsupported part type %q", part.Type)
			}
		}
		switch message.Role {
		case "user", "tool":
			// Anthropic carries tool results in user-role messages.
			out = append(out, anthropic.MessageParam{Role: anthropic.MessageParamRoleUser, Content: blocks})
		case "assistant":
			out = append(out, anthropic.MessageParam{Role: anthropic.MessageParamRoleAssistant, Content: blocks})
		default:
			return nil, fmt.Errorf("anthropic: unsupported role %q", message.Role)
		}
	}
	return out, nil
}
