package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/config"
)

func TestDomainEndpointsRequireDatabase(t *testing.T) {
	server := NewServer(config.Config{}, nil, nil, slog.Default())

	paths := []string{
		"/api/v1/agents",
		"/api/v1/tools",
		"/api/v1/ocr/extractors",
		"/api/v1/ocr/bindings",
		"/api/v1/ocr/runs",
	}

	for _, path := range paths {
		t.Run(path, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, path, nil)

			server.ServeHTTP(recorder, request)

			if recorder.Code != http.StatusServiceUnavailable {
				t.Fatalf("status = %d, want %d", recorder.Code, http.StatusServiceUnavailable)
			}
			if !strings.Contains(recorder.Body.String(), "DATABASE_URL is not configured") {
				t.Fatalf("body = %s, want DATABASE_URL message", recorder.Body.String())
			}
		})
	}
}

func TestLLMCatalogDoesNotRequireDatabase(t *testing.T) {
	server := NewServer(config.Config{}, nil, nil, slog.Default())
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/api/v1/llm/providers", nil)

	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", recorder.Code, http.StatusOK)
	}
}
