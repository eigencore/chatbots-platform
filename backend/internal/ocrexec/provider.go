// Package ocrexec executes OCR runs (docs/ocr-redesign.md): an extractor
// version's JSON Schema is sent to a multimodal LLM as a structured-output
// contract, with an ordered provider fallback chain and per-attempt metrics.
package ocrexec

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// ExtractRequest is one attempt against one model.
type ExtractRequest struct {
	// ModelID is the catalog form "provider/model", e.g.
	// "anthropic/claude-sonnet-4-5".
	ModelID        string
	Prompt         string
	Schema         json.RawMessage
	ImageMediaType string
	ImageBase64    string
}

type ExtractResult struct {
	OutputJSON   json.RawMessage
	InputTokens  int
	OutputTokens int
}

// VisionProvider adapts one LLM provider's multimodal structured-output API.
type VisionProvider interface {
	// ID is the provider prefix it serves, e.g. "anthropic".
	ID() string
	Extract(ctx context.Context, req ExtractRequest) (ExtractResult, error)
}

// SplitModelID splits "provider/model" into its parts.
func SplitModelID(modelID string) (provider string, model string, err error) {
	parts := strings.SplitN(modelID, "/", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", fmt.Errorf("model id %q must have the form provider/model", modelID)
	}
	return parts[0], parts[1], nil
}

type ProviderSet map[string]VisionProvider

func NewProviderSet(providers ...VisionProvider) ProviderSet {
	set := ProviderSet{}
	for _, p := range providers {
		set[p.ID()] = p
	}
	return set
}

func (s ProviderSet) For(modelID string) (VisionProvider, string, error) {
	providerID, model, err := SplitModelID(modelID)
	if err != nil {
		return nil, "", err
	}
	provider, ok := s[providerID]
	if !ok {
		return nil, "", fmt.Errorf("no vision provider configured for %q", providerID)
	}
	return provider, model, nil
}
