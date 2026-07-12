// Package modelid parses catalog model identifiers of the form
// "<provider>/<model>", the single format shared by the chat runtime
// (llmruntime), embeddings, and the OCR vision runtime (ocrexec).
package modelid

import (
	"fmt"
	"strings"
)

// Split splits "anthropic/claude-sonnet-4-5" into provider and model.
func Split(modelID string) (provider string, model string, err error) {
	provider, model, found := strings.Cut(modelID, "/")
	if !found || provider == "" || model == "" {
		return "", "", fmt.Errorf("model id %q must be provider/model", modelID)
	}
	return provider, model, nil
}
