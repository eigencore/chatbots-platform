package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
)

// The chat SSE handler type-asserts http.Flusher on the writer it receives.
// The logger middleware wraps the writer, so its recorder must keep exposing
// Flush or streaming breaks with "streaming is not supported".
func TestRequestLoggerPreservesFlusher(t *testing.T) {
	var flushable bool
	handler := requestLogger(slog.Default(), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, flushable = w.(http.Flusher)
	}))

	rec := httptest.NewRecorder() // httptest.ResponseRecorder implements http.Flusher
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))

	if !flushable {
		t.Fatal("writer passed through requestLogger no longer implements http.Flusher")
	}
}
