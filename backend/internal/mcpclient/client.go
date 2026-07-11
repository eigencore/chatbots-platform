// Package mcpclient connects to remote MCP servers over streamable HTTP or
// SSE using the official Go SDK. stdio is intentionally unsupported: this is
// a multi-tenant platform and spawning tenant processes is out of scope
// (docs/DECISIONS-PENDING.md).
package mcpclient

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// ServerSpec is the slice of an mcp_servers row the client needs to connect.
type ServerSpec struct {
	ID        string
	Endpoint  string
	Transport string // "http" (streamable HTTP) | "sse" (legacy)
	Headers   map[string]string
	SecretRef *string
	AuthMode  string
	TimeoutMs int
}

// RemoteTool is one entry of a server's tools/list response.
type RemoteTool struct {
	Name        string
	Description string
	InputSchema json.RawMessage
}

// ServerInfo mirrors the MCP initialize handshake's serverInfo.
type ServerInfo struct {
	Name    string
	Version string
}

// TestResult is the outcome of a connectivity check against a server.
type TestResult struct {
	OK         bool
	Status     string // "healthy" | "offline"
	LatencyMs  int
	ServerInfo *ServerInfo
	Error      *string
}

// Client dials remote MCP servers. Header values may contain
// {{secrets.NAME}} placeholders resolved through the SecretResolver at call
// time; resolved values never appear in errors or logs.
type Client struct {
	secrets toolexec.SecretResolver
}

func New(secrets toolexec.SecretResolver) *Client {
	return &Client{secrets: secrets}
}

var secretPlaceholder = regexp.MustCompile(`\{\{\s*secrets\.([A-Za-z0-9_.-]+)\s*\}\}`)

// headerRoundTripper injects pre-resolved headers into every outgoing
// request of the MCP transport.
type headerRoundTripper struct {
	base    http.RoundTripper
	headers map[string]string
}

func (t headerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	for key, value := range t.headers {
		clone.Header.Set(key, value)
	}
	return t.base.RoundTrip(clone)
}

// resolveHeaders expands secret placeholders in the configured headers and
// adds a bearer Authorization header from SecretRef when auth is enabled and
// no Authorization header was configured explicitly.
func (c *Client) resolveHeaders(ctx context.Context, spec ServerSpec) (map[string]string, error) {
	headers := make(map[string]string, len(spec.Headers)+1)
	for key, value := range spec.Headers {
		var resolveErr error
		expanded := secretPlaceholder.ReplaceAllStringFunc(value, func(raw string) string {
			name := secretPlaceholder.FindStringSubmatch(raw)[1]
			resolved, err := c.secrets.Resolve(ctx, name)
			if err != nil {
				resolveErr = fmt.Errorf("resolve secret for header %q: %w", key, err)
				return ""
			}
			return resolved
		})
		if resolveErr != nil {
			return nil, resolveErr
		}
		headers[key] = expanded
	}

	hasAuthHeader := false
	for key := range headers {
		if http.CanonicalHeaderKey(key) == "Authorization" {
			hasAuthHeader = true
			break
		}
	}
	if spec.AuthMode != "" && spec.AuthMode != "none" && spec.SecretRef != nil && *spec.SecretRef != "" && !hasAuthHeader {
		token, err := c.secrets.Resolve(ctx, *spec.SecretRef)
		if err != nil {
			return nil, fmt.Errorf("resolve auth secret: %w", err)
		}
		headers["Authorization"] = "Bearer " + token
	}
	return headers, nil
}

// connect validates the transport, resolves headers and opens an initialized
// MCP session. Callers own the returned session and must Close it.
func (c *Client) connect(ctx context.Context, spec ServerSpec) (*mcp.ClientSession, error) {
	headers, err := c.resolveHeaders(ctx, spec)
	if err != nil {
		return nil, err
	}
	httpClient := &http.Client{
		Transport: headerRoundTripper{base: http.DefaultTransport, headers: headers},
	}

	var transport mcp.Transport
	switch spec.Transport {
	case "http":
		transport = &mcp.StreamableClientTransport{Endpoint: spec.Endpoint, HTTPClient: httpClient}
	case "sse":
		transport = &mcp.SSEClientTransport{Endpoint: spec.Endpoint, HTTPClient: httpClient}
	case "stdio":
		return nil, fmt.Errorf(`transport "stdio" is not supported: only remote transports "http" and "sse" are allowed`)
	default:
		return nil, fmt.Errorf("unsupported mcp transport %q (want \"http\" or \"sse\")", spec.Transport)
	}

	client := mcp.NewClient(&mcp.Implementation{Name: "chatbots-platform", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, transport, nil)
	if err != nil {
		return nil, fmt.Errorf("connect to mcp server: %w", err)
	}
	return session, nil
}

// withTimeout applies the spec's per-call timeout when configured.
func withTimeout(ctx context.Context, spec ServerSpec) (context.Context, context.CancelFunc) {
	if spec.TimeoutMs > 0 {
		return context.WithTimeout(ctx, time.Duration(spec.TimeoutMs)*time.Millisecond)
	}
	return context.WithCancel(ctx)
}

// Test performs the initialize handshake and reports health. It never fails
// hard: connection problems come back as an offline result with the error.
func (c *Client) Test(ctx context.Context, spec ServerSpec) TestResult {
	ctx, cancel := withTimeout(ctx, spec)
	defer cancel()

	started := time.Now()
	session, err := c.connect(ctx, spec)
	latency := int(time.Since(started).Milliseconds())
	if err != nil {
		message := err.Error()
		return TestResult{OK: false, Status: "offline", LatencyMs: latency, Error: &message}
	}
	defer session.Close()

	result := TestResult{OK: true, Status: "healthy", LatencyMs: latency}
	if init := session.InitializeResult(); init != nil && init.ServerInfo != nil {
		result.ServerInfo = &ServerInfo{Name: init.ServerInfo.Name, Version: init.ServerInfo.Version}
	}
	return result
}

// ListTools fetches the server's full tool list, following pagination.
func (c *Client) ListTools(ctx context.Context, spec ServerSpec) ([]RemoteTool, error) {
	ctx, cancel := withTimeout(ctx, spec)
	defer cancel()

	session, err := c.connect(ctx, spec)
	if err != nil {
		return nil, err
	}
	defer session.Close()

	tools := make([]RemoteTool, 0)
	cursor := ""
	for {
		page, err := session.ListTools(ctx, &mcp.ListToolsParams{Cursor: cursor})
		if err != nil {
			return nil, fmt.Errorf("list mcp tools: %w", err)
		}
		for _, tool := range page.Tools {
			schema := json.RawMessage(`{}`)
			if tool.InputSchema != nil {
				encoded, err := json.Marshal(tool.InputSchema)
				if err != nil {
					return nil, fmt.Errorf("marshal input schema of tool %q: %w", tool.Name, err)
				}
				schema = encoded
			}
			tools = append(tools, RemoteTool{Name: tool.Name, Description: tool.Description, InputSchema: schema})
		}
		if page.NextCursor == "" {
			return tools, nil
		}
		cursor = page.NextCursor
	}
}

// CallTool invokes a remote tool. Result precedence: structuredContent if
// present, else the concatenated text content, else nil. A result flagged
// IsError becomes a Go error carrying the text content.
func (c *Client) CallTool(ctx context.Context, spec ServerSpec, toolName string, args map[string]any) (any, error) {
	ctx, cancel := withTimeout(ctx, spec)
	defer cancel()

	session, err := c.connect(ctx, spec)
	if err != nil {
		return nil, err
	}
	defer session.Close()

	result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: toolName, Arguments: args})
	if err != nil {
		return nil, fmt.Errorf("call mcp tool %q: %w", toolName, err)
	}

	var text strings.Builder
	for _, content := range result.Content {
		if tc, ok := content.(*mcp.TextContent); ok {
			text.WriteString(tc.Text)
		}
	}

	if result.IsError {
		message := text.String()
		if message == "" {
			message = "tool returned an error without a message"
		}
		return nil, fmt.Errorf("mcp tool %q failed: %s", toolName, message)
	}
	if result.StructuredContent != nil {
		return result.StructuredContent, nil
	}
	if text.Len() > 0 {
		return text.String(), nil
	}
	return nil, nil
}
