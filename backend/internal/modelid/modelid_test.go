package modelid

import "testing"

func TestSplit(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		provider string
		model    string
		wantErr  bool
	}{
		{"valid", "anthropic/claude-sonnet-4-5", "anthropic", "claude-sonnet-4-5", false},
		{"model with slash", "openai/ft/custom", "openai", "ft/custom", false},
		{"missing slash", "claude-sonnet-4-5", "", "", true},
		{"empty provider", "/model", "", "", true},
		{"empty model", "openai/", "", "", true},
		{"empty", "", "", "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			provider, model, err := Split(tt.input)
			if (err != nil) != tt.wantErr {
				t.Fatalf("Split(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			}
			if provider != tt.provider || model != tt.model {
				t.Fatalf("Split(%q) = (%q, %q), want (%q, %q)", tt.input, provider, model, tt.provider, tt.model)
			}
		})
	}
}
