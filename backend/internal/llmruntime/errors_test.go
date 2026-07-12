package llmruntime

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

func TestProviderErrorRetryable(t *testing.T) {
	tests := []struct {
		status int
		want   bool
	}{
		{429, true},
		{500, true},
		{502, true},
		{529, true},
		{400, false},
		{401, false},
		{404, false},
		{422, false},
	}
	for _, tt := range tests {
		t.Run(fmt.Sprint(tt.status), func(t *testing.T) {
			err := &ProviderError{Provider: "x", Status: tt.status}
			if got := err.Retryable(); got != tt.want {
				t.Fatalf("Retryable(%d) = %v, want %v", tt.status, got, tt.want)
			}
		})
	}
}

func TestIsRetryable(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{"nil", nil, false},
		{"wrapped retryable provider error", fmt.Errorf("step: %w", &ProviderError{Status: 429}), true},
		{"permanent provider error", &ProviderError{Status: 401}, false},
		{"context canceled", context.Canceled, false},
		{"context deadline", fmt.Errorf("x: %w", context.DeadlineExceeded), false},
		{"transport failure", &url.Error{Op: "Post", URL: "http://x", Err: errors.New("connection refused")}, true},
		{"opaque error", errors.New("bad schema"), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := IsRetryable(tt.err); got != tt.want {
				t.Fatalf("IsRetryable(%v) = %v, want %v", tt.err, got, tt.want)
			}
		})
	}
}

func TestParseRetryAfter(t *testing.T) {
	tests := []struct {
		name   string
		header string
		want   time.Duration
	}{
		{"empty", "", 0},
		{"seconds", "7", 7 * time.Second},
		{"negative", "-3", 0},
		{"garbage", "soon", 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := parseRetryAfter(tt.header); got != tt.want {
				t.Fatalf("parseRetryAfter(%q) = %v, want %v", tt.header, got, tt.want)
			}
		})
	}

	t.Run("http date", func(t *testing.T) {
		header := time.Now().Add(30 * time.Second).UTC().Format(http.TimeFormat)
		got := parseRetryAfter(header)
		if got <= 0 || got > 30*time.Second {
			t.Fatalf("parseRetryAfter(date) = %v, want ~30s", got)
		}
	})
}

func TestOpenAIRateLimitIsTypedProviderError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Retry-After", "2")
		w.WriteHeader(http.StatusTooManyRequests)
		fmt.Fprint(w, `{"error":{"message":"rate limited"}}`)
	}))
	t.Cleanup(server.Close)
	provider := &OpenAIProvider{baseURL: server.URL, apiKey: "k", client: server.Client()}

	_, err := provider.Chat(context.Background(), ChatRequest{
		ModelID:  "openai/gpt-test",
		Messages: []Message{{Role: "user", Parts: []Part{{Type: "text", Text: "hi"}}}},
	}, nil)

	var providerErr *ProviderError
	if !errors.As(err, &providerErr) {
		t.Fatalf("error = %T (%v), want *ProviderError", err, err)
	}
	if providerErr.Status != 429 || providerErr.RetryAfter != 2*time.Second {
		t.Fatalf("ProviderError = %+v, want status 429 retryAfter 2s", providerErr)
	}
	if !IsRetryable(err) {
		t.Fatal("429 must be retryable")
	}
	if RetryAfterOf(err) != 2*time.Second {
		t.Fatalf("RetryAfterOf = %v, want 2s", RetryAfterOf(err))
	}
}

func TestProviderErrorUnwrap(t *testing.T) {
	cause := errors.New("original SDK failure")
	wrapped := fmt.Errorf("step: %w", &ProviderError{Provider: "anthropic", Status: 529, Message: "overloaded", Err: cause})

	if !errors.Is(wrapped, cause) {
		t.Fatal("errors.Is must reach the original cause through ProviderError.Unwrap")
	}
	var providerErr *ProviderError
	if !errors.As(wrapped, &providerErr) || providerErr.Status != 529 {
		t.Fatalf("errors.As(ProviderError) = %+v", providerErr)
	}
	// Retry classification still keyed on the ProviderError itself.
	if !IsRetryable(wrapped) {
		t.Fatal("wrapped 529 must stay retryable")
	}

	// A ProviderError without an underlying error unwraps to nil and does
	// not accidentally match unrelated sentinels.
	bare := &ProviderError{Provider: "openai", Status: 400, Message: "bad request"}
	if bare.Unwrap() != nil {
		t.Fatalf("Unwrap() = %v, want nil", bare.Unwrap())
	}
	if errors.Is(bare, cause) {
		t.Fatal("bare ProviderError must not match an unrelated cause")
	}
}

func TestProviderErrorDoesNotMaskContextCancellation(t *testing.T) {
	// A ProviderError wrapping a context error must not be retried even if
	// its status looks transient: the caller's budget is gone.
	err := &ProviderError{Provider: "x", Status: 500, Message: "cut mid-flight", Err: context.Canceled}
	if IsRetryable(err) {
		t.Fatal("a provider error carrying context.Canceled must not be retryable")
	}
}
