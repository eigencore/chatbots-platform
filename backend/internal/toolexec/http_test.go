package toolexec

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHTTPExecutorExecute(t *testing.T) {
	var captured struct {
		method string
		path   string
		query  string
		auth   string
		body   string
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		captured.method = r.Method
		captured.path = r.URL.Path
		captured.query = r.URL.RawQuery
		captured.auth = r.Header.Get("Authorization")
		payload, _ := io.ReadAll(r.Body)
		captured.body = string(payload)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"id":"ord_123","total":99.5},"noise":"drop me"}`))
	}))
	defer server.Close()

	// httptest binds to 127.0.0.1, so the SSRF guard must be disabled here.
	executor := NewHTTPExecutor(true)
	secrets := StaticResolver{"CRM_KEY": "sk-crm"}
	config := []byte(`{
		"method": "POST",
		"url": "` + server.URL + `/orders/{{args.orderId}}",
		"headers": {"Authorization": "Bearer {{secrets.CRM_KEY}}"},
		"query": {"limit": "{{args.limit}}"},
		"body": {"note": "{{args.note}}", "count": 2},
		"transform": "({id: response.data.id, total: response.data.total})"
	}`)
	args := map[string]any{"orderId": "ord_123", "limit": float64(10), "note": "hello"}

	result, resolvedSecrets, err := executor.Execute(context.Background(), config, args, secrets, 5*time.Second)
	if err != nil {
		t.Fatalf("Execute() error = %v", err)
	}

	if captured.method != "POST" || captured.path != "/orders/ord_123" {
		t.Fatalf("request = %s %s, want POST /orders/ord_123", captured.method, captured.path)
	}
	if captured.query != "limit=10" {
		t.Fatalf("query = %q, want limit=10", captured.query)
	}
	if captured.auth != "Bearer sk-crm" {
		t.Fatalf("auth header = %q", captured.auth)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(captured.body), &body); err != nil || body["note"] != "hello" || body["count"] != float64(2) {
		t.Fatalf("body = %q", captured.body)
	}

	shaped, ok := result.(map[string]any)
	if !ok || shaped["id"] != "ord_123" || shaped["total"] != 99.5 {
		t.Fatalf("transformed result = %#v", result)
	}
	if _, present := shaped["noise"]; present {
		t.Fatalf("transform did not drop unselected fields: %#v", result)
	}
	if len(resolvedSecrets) != 1 || resolvedSecrets[0] != "sk-crm" {
		t.Fatalf("resolvedSecrets = %v", resolvedSecrets)
	}
}

func TestHTTPExecutorUpstreamError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusBadGateway)
	}))
	defer server.Close()

	executor := NewHTTPExecutor(true)
	_, _, err := executor.Execute(context.Background(), []byte(`{"url":"`+server.URL+`"}`), nil, nil, time.Second)
	if err == nil || !strings.Contains(err.Error(), "502") {
		t.Fatalf("error = %v, want upstream 502", err)
	}
}

func TestHTTPExecutorBlocksPrivateAddresses(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer server.Close()

	executor := NewHTTPExecutor(false)
	_, _, err := executor.Execute(context.Background(), []byte(`{"url":"`+server.URL+`"}`), nil, nil, time.Second)
	if err == nil || !strings.Contains(err.Error(), "internal address") {
		t.Fatalf("error = %v, want internal-address rejection", err)
	}
}

func TestHTTPExecutorRejectsNonHTTPSchemes(t *testing.T) {
	executor := NewHTTPExecutor(true)
	_, _, err := executor.Execute(context.Background(), []byte(`{"url":"file:///etc/passwd"}`), nil, nil, time.Second)
	if err == nil || !strings.Contains(err.Error(), "unsupported scheme") {
		t.Fatalf("error = %v, want scheme rejection", err)
	}
}

func TestHTTPExecutorTimeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(500 * time.Millisecond)
	}))
	defer server.Close()

	executor := NewHTTPExecutor(true)
	_, _, err := executor.Execute(context.Background(), []byte(`{"url":"`+server.URL+`"}`), nil, nil, 50*time.Millisecond)
	if err == nil {
		t.Fatal("error = nil, want timeout")
	}
}
