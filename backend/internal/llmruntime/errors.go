package llmruntime

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// ProviderError is a typed upstream failure: providers attach the HTTP
// status (and Retry-After when present) so callers can distinguish transient
// errors (429/5xx) from permanent ones instead of parsing opaque strings.
type ProviderError struct {
	Provider   string
	Status     int
	RetryAfter time.Duration // parsed Retry-After header; 0 when absent
	Message    string
	// Err preserves the underlying Go error when one exists (e.g. the
	// Anthropic SDK's *anthropic.Error), so errors.Is/As keep reaching the
	// original cause through Unwrap. Nil for raw-HTTP providers where the
	// failure is only a status + body.
	Err error
}

func (e *ProviderError) Error() string {
	return fmt.Sprintf("%s: upstream returned %d: %s", e.Provider, e.Status, e.Message)
}

func (e *ProviderError) Unwrap() error { return e.Err }

// Retryable reports whether the upstream status is worth retrying.
func (e *ProviderError) Retryable() bool {
	return e.Status == http.StatusTooManyRequests || e.Status >= 500
}

// IsRetryable reports whether a Chat error is transient: a retryable
// ProviderError (429/5xx) or a transport-level network failure (timeouts,
// resets, DNS). Context cancellation/deadline is never retryable — the
// caller's budget is gone.
func IsRetryable(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var providerErr *ProviderError
	if errors.As(err, &providerErr) {
		return providerErr.Retryable()
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return true
	}
	// url.Error wraps http.Client transport failures (conn refused/reset,
	// DNS) that don't implement net.Error directly.
	var urlErr *url.Error
	return errors.As(err, &urlErr)
}

// RetryAfterOf extracts the provider-mandated wait, when the error carries
// one.
func RetryAfterOf(err error) time.Duration {
	var providerErr *ProviderError
	if errors.As(err, &providerErr) {
		return providerErr.RetryAfter
	}
	return 0
}

// parseRetryAfter reads an RFC 9110 Retry-After header value: either
// delay-seconds or an HTTP-date.
func parseRetryAfter(header string) time.Duration {
	if header == "" {
		return 0
	}
	if seconds, err := strconv.Atoi(header); err == nil {
		if seconds < 0 {
			return 0
		}
		return time.Duration(seconds) * time.Second
	}
	if at, err := http.ParseTime(header); err == nil {
		if wait := time.Until(at); wait > 0 {
			return wait
		}
	}
	return 0
}

// retryAfterFromResponse is a convenience for providers holding a raw
// *http.Response.
func retryAfterFromResponse(resp *http.Response) time.Duration {
	if resp == nil {
		return 0
	}
	return parseRetryAfter(resp.Header.Get("Retry-After"))
}
