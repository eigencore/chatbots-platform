package ocrexec

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/anthropics/anthropic-sdk-go"

	"github.com/aleon/chatbots-platform/backend/internal/modelid"
)

// AnthropicProvider extracts via the official SDK using forced tool use: the
// extractor's JSON Schema becomes the tool's input schema, so the model's
// arguments ARE the structured output (docs/ocr-redesign.md §2.3).
type AnthropicProvider struct {
	client anthropic.Client
}

// NewAnthropicProvider builds a provider using the SDK's default credential
// resolution (ANTHROPIC_API_KEY et al.) — no key material handled here.
func NewAnthropicProvider() *AnthropicProvider {
	client := anthropic.NewClient()
	return &AnthropicProvider{client: client}
}

func (p *AnthropicProvider) ID() string { return "anthropic" }

const extractionToolName = "record_extraction"

func (p *AnthropicProvider) Extract(ctx context.Context, req ExtractRequest) (ExtractResult, error) {
	_, model, err := modelid.Split(req.ModelID)
	if err != nil {
		return ExtractResult{}, err
	}

	var schema map[string]any
	if err := json.Unmarshal(req.Schema, &schema); err != nil {
		return ExtractResult{}, fmt.Errorf("anthropic: invalid output schema: %w", err)
	}
	properties, _ := schema["properties"].(map[string]any)

	inputSchema := anthropic.ToolInputSchemaParam{Properties: properties}
	if required, ok := schema["required"].([]any); ok {
		inputSchema.Required = toStringSlice(required)
	}

	tool := anthropic.ToolParam{
		Name:        extractionToolName,
		Description: anthropic.String("Record the fields extracted from the document."),
		InputSchema: inputSchema,
	}

	message, err := p.client.Messages.New(ctx, anthropic.MessageNewParams{
		Model:     anthropic.Model(model),
		MaxTokens: 4096,
		Tools:     []anthropic.ToolUnionParam{{OfTool: &tool}},
		ToolChoice: anthropic.ToolChoiceUnionParam{
			OfTool: &anthropic.ToolChoiceToolParam{Name: extractionToolName},
		},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(
				anthropic.NewImageBlockBase64(req.ImageMediaType, req.ImageBase64),
				anthropic.NewTextBlock(req.Prompt),
			),
		},
	})
	if err != nil {
		return ExtractResult{}, fmt.Errorf("anthropic: %w", err)
	}

	for _, block := range message.Content {
		if variant, ok := block.AsAny().(anthropic.ToolUseBlock); ok {
			return ExtractResult{
				OutputJSON:   json.RawMessage(variant.JSON.Input.Raw()),
				InputTokens:  int(message.Usage.InputTokens),
				OutputTokens: int(message.Usage.OutputTokens),
			}, nil
		}
	}
	return ExtractResult{}, fmt.Errorf("anthropic: response contained no tool_use block (stop_reason %q)", message.StopReason)
}

func toStringSlice(values []any) []string {
	out := make([]string, 0, len(values))
	for _, v := range values {
		if s, ok := v.(string); ok {
			out = append(out, s)
		}
	}
	return out
}
