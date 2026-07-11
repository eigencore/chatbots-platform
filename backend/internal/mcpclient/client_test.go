package mcpclient

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type addIn struct {
	A int `json:"a"`
	B int `json:"b"`
}

type addOut struct {
	Sum int `json:"sum"`
}

// headerCapture records request headers seen by the test MCP server.
type headerCapture struct {
	mu   sync.Mutex
	last http.Header
}

func (c *headerCapture) set(h http.Header) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.last = h.Clone()
}

func (c *headerCapture) get(key string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.last == nil {
		return ""
	}
	return c.last.Get(key)
}

// newTestServer starts an in-process MCP server over streamable HTTP with an
// "adder" tool (structured output), a "texty" tool (text-only output) and a
// "boom" tool (always errors).
func newTestServer(t *testing.T) (*httptest.Server, *headerCapture) {
	t.Helper()

	server := mcp.NewServer(&mcp.Implementation{Name: "test-server", Version: "9.9.9"}, nil)
	mcp.AddTool(server, &mcp.Tool{Name: "adder", Description: "adds two integers"},
		func(_ context.Context, _ *mcp.CallToolRequest, in addIn) (*mcp.CallToolResult, addOut, error) {
			return nil, addOut{Sum: in.A + in.B}, nil
		})
	mcp.AddTool(server, &mcp.Tool{Name: "texty", Description: "returns plain text"},
		func(_ context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
			return &mcp.CallToolResult{Content: []mcp.Content{
				&mcp.TextContent{Text: "hello "},
				&mcp.TextContent{Text: "world"},
			}}, nil, nil
		})
	mcp.AddTool(server, &mcp.Tool{Name: "boom", Description: "always fails"},
		func(_ context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
			return &mcp.CallToolResult{
				IsError: true,
				Content: []mcp.Content{&mcp.TextContent{Text: "kapow: upstream exploded"}},
			}, nil, nil
		})

	handler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server }, nil)
	capture := &headerCapture{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capture.set(r.Header)
		handler.ServeHTTP(w, r)
	}))
	t.Cleanup(ts.Close)
	return ts, capture
}

func testSpec(endpoint string) ServerSpec {
	return ServerSpec{
		ID:        "mcpsrv_test",
		Endpoint:  endpoint,
		Transport: "http",
		AuthMode:  "none",
		TimeoutMs: 5000,
	}
}

func TestClientTest(t *testing.T) {
	ts, _ := newTestServer(t)
	client := New(toolexec.StaticResolver{})

	t.Run("healthy server", func(t *testing.T) {
		result := client.Test(context.Background(), testSpec(ts.URL))
		if !result.OK || result.Status != "healthy" {
			t.Fatalf("Test() = (ok=%v, status=%q), want (true, healthy); error=%v", result.OK, result.Status, result.Error)
		}
		if result.LatencyMs < 0 {
			t.Fatalf("latencyMs = %d, want >= 0", result.LatencyMs)
		}
		if result.ServerInfo == nil || result.ServerInfo.Name != "test-server" || result.ServerInfo.Version != "9.9.9" {
			t.Fatalf("serverInfo = %+v, want name test-server version 9.9.9", result.ServerInfo)
		}
		if result.Error != nil {
			t.Fatalf("error = %q, want nil", *result.Error)
		}
	})

	t.Run("dead endpoint is offline", func(t *testing.T) {
		spec := testSpec("http://127.0.0.1:1")
		spec.TimeoutMs = 1500
		result := client.Test(context.Background(), spec)
		if result.OK || result.Status != "offline" {
			t.Fatalf("Test() = (ok=%v, status=%q), want (false, offline)", result.OK, result.Status)
		}
		if result.Error == nil || *result.Error == "" {
			t.Fatalf("error = %v, want a connection error message", result.Error)
		}
		if result.ServerInfo != nil {
			t.Fatalf("serverInfo = %+v, want nil", result.ServerInfo)
		}
	})
}

func TestClientListTools(t *testing.T) {
	ts, _ := newTestServer(t)
	client := New(toolexec.StaticResolver{})

	tools, err := client.ListTools(context.Background(), testSpec(ts.URL))
	if err != nil {
		t.Fatalf("ListTools() error = %v", err)
	}
	if len(tools) != 3 {
		t.Fatalf("ListTools() returned %d tools, want 3", len(tools))
	}

	var adder *RemoteTool
	for i := range tools {
		if tools[i].Name == "adder" {
			adder = &tools[i]
		}
	}
	if adder == nil {
		t.Fatalf("ListTools() is missing the adder tool: %+v", tools)
	}
	if adder.Description != "adds two integers" {
		t.Fatalf("adder description = %q", adder.Description)
	}
	var schema map[string]any
	if err := json.Unmarshal(adder.InputSchema, &schema); err != nil {
		t.Fatalf("adder schema is not valid JSON: %v (%s)", err, adder.InputSchema)
	}
	properties, ok := schema["properties"].(map[string]any)
	if !ok {
		t.Fatalf("adder schema has no properties object: %s", adder.InputSchema)
	}
	if _, ok := properties["a"]; !ok {
		t.Fatalf("adder schema is missing property a: %s", adder.InputSchema)
	}
}

func TestClientCallTool(t *testing.T) {
	ts, _ := newTestServer(t)
	client := New(toolexec.StaticResolver{})
	spec := testSpec(ts.URL)

	t.Run("structured result round-trip", func(t *testing.T) {
		result, err := client.CallTool(context.Background(), spec, "adder", map[string]any{"a": 2, "b": 3})
		if err != nil {
			t.Fatalf("CallTool() error = %v", err)
		}
		encoded, err := json.Marshal(result)
		if err != nil {
			t.Fatalf("marshal result: %v", err)
		}
		if string(encoded) != `{"sum":5}` {
			t.Fatalf("result = %s, want {\"sum\":5}", encoded)
		}
	})

	t.Run("text-only result concatenates content", func(t *testing.T) {
		result, err := client.CallTool(context.Background(), spec, "texty", map[string]any{})
		if err != nil {
			t.Fatalf("CallTool() error = %v", err)
		}
		if result != "hello world" {
			t.Fatalf("result = %#v, want \"hello world\"", result)
		}
	})

	t.Run("IsError becomes a Go error with the text content", func(t *testing.T) {
		_, err := client.CallTool(context.Background(), spec, "boom", map[string]any{})
		if err == nil {
			t.Fatalf("CallTool() error = nil, want tool error")
		}
		if !strings.Contains(err.Error(), "kapow: upstream exploded") {
			t.Fatalf("error = %q, want it to carry the tool's text content", err)
		}
	})
}

func TestClientHeaderInjection(t *testing.T) {
	ts, capture := newTestServer(t)
	secretRef := "projects/p/secrets/mcp-token/versions/1"
	client := New(toolexec.StaticResolver{
		"API_KEY": "resolved-api-key",
		secretRef: "resolved-bearer-token",
	})

	spec := testSpec(ts.URL)
	spec.AuthMode = "api_key"
	spec.SecretRef = &secretRef
	spec.Headers = map[string]string{
		"X-Static": "static-value",
		"X-Token":  "{{secrets.API_KEY}}",
	}

	if _, err := client.ListTools(context.Background(), spec); err != nil {
		t.Fatalf("ListTools() error = %v", err)
	}

	if got := capture.get("X-Static"); got != "static-value" {
		t.Fatalf("X-Static = %q, want static-value", got)
	}
	if got := capture.get("X-Token"); got != "resolved-api-key" {
		t.Fatalf("X-Token = %q, want the resolved secret", got)
	}
	if got := capture.get("Authorization"); got != "Bearer resolved-bearer-token" {
		t.Fatalf("Authorization = %q, want bearer token from secretRef", got)
	}
}

func TestClientAuthorizationHeaderNotOverridden(t *testing.T) {
	ts, capture := newTestServer(t)
	secretRef := "ref"
	client := New(toolexec.StaticResolver{"CUSTOM": "custom-token", secretRef: "unused"})

	spec := testSpec(ts.URL)
	spec.AuthMode = "api_key"
	spec.SecretRef = &secretRef
	spec.Headers = map[string]string{"Authorization": "Custom {{secrets.CUSTOM}}"}

	if _, err := client.ListTools(context.Background(), spec); err != nil {
		t.Fatalf("ListTools() error = %v", err)
	}
	if got := capture.get("Authorization"); got != "Custom custom-token" {
		t.Fatalf("Authorization = %q, want the configured header to win", got)
	}
}

func TestClientRejectsUnsupportedTransports(t *testing.T) {
	client := New(toolexec.StaticResolver{})

	tests := []struct {
		name      string
		transport string
		wantIn    string
	}{
		{name: "stdio is explicitly unsupported", transport: "stdio", wantIn: "stdio"},
		{name: "unknown transport", transport: "carrier-pigeon", wantIn: "unsupported mcp transport"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			spec := testSpec("http://127.0.0.1:1")
			spec.Transport = tt.transport

			if _, err := client.ListTools(context.Background(), spec); err == nil || !strings.Contains(err.Error(), tt.wantIn) {
				t.Fatalf("ListTools() error = %v, want message containing %q", err, tt.wantIn)
			}
			if _, err := client.CallTool(context.Background(), spec, "adder", nil); err == nil || !strings.Contains(err.Error(), tt.wantIn) {
				t.Fatalf("CallTool() error = %v, want message containing %q", err, tt.wantIn)
			}
			result := client.Test(context.Background(), spec)
			if result.OK || result.Status != "offline" || result.Error == nil || !strings.Contains(*result.Error, tt.wantIn) {
				t.Fatalf("Test() = %+v, want offline with error containing %q", result, tt.wantIn)
			}
		})
	}
}

func TestClientSecretsNeverLeakIntoErrors(t *testing.T) {
	client := New(toolexec.UnconfiguredResolver{})
	spec := testSpec("http://127.0.0.1:1")
	spec.Headers = map[string]string{"X-Token": "{{secrets.MISSING}}"}

	_, err := client.ListTools(context.Background(), spec)
	if err == nil {
		t.Fatalf("ListTools() error = nil, want resolver failure")
	}
	if !strings.Contains(err.Error(), "X-Token") {
		t.Fatalf("error = %q, want it to name the failing header", err)
	}
}
