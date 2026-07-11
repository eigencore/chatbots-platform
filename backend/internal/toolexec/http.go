package toolexec

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"syscall"
	"time"
)

// HTTPConfig is the shape of tool_versions.invocation_config_json for
// invocation_type='http' (docs/tools-redesign.md §2). Every string value in
// url, headers, query, and body supports {{args...}} and {{secrets...}}
// placeholders. transform is an optional pure JS expression evaluated with
// `response` (parsed JSON body) and `args` bound; its result becomes the tool
// result handed to the LLM.
type HTTPConfig struct {
	Method    string            `json:"method"`
	URL       string            `json:"url"`
	Headers   map[string]string `json:"headers"`
	Query     map[string]string `json:"query"`
	Body      any               `json:"body"`
	Transform string            `json:"transform"`
}

const maxHTTPResponseBytes = 4 << 20 // 4 MiB

type HTTPExecutor struct {
	client *http.Client
	// allowPrivateHosts disables the SSRF guard. Only for local development
	// and tests; production keeps the default (false).
	allowPrivateHosts bool
}

func NewHTTPExecutor(allowPrivateHosts bool) *HTTPExecutor {
	dialer := &net.Dialer{
		Timeout: 10 * time.Second,
		Control: func(network, address string, _ syscall.RawConn) error {
			if allowPrivateHosts {
				return nil
			}
			return blockPrivateAddress(address)
		},
	}
	return &HTTPExecutor{
		allowPrivateHosts: allowPrivateHosts,
		client: &http.Client{
			Transport: &http.Transport{
				DialContext:           dialer.DialContext,
				MaxIdleConns:          32,
				IdleConnTimeout:       60 * time.Second,
				TLSHandshakeTimeout:   10 * time.Second,
				ResponseHeaderTimeout: 30 * time.Second,
			},
			// Redirects could bounce a public URL onto an internal address;
			// the dialer guard runs on every hop, so following them is safe,
			// but cap the count.
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= 5 {
					return fmt.Errorf("too many redirects")
				}
				return nil
			},
		},
	}
}

// Execute performs the declarative HTTP call and returns the (optionally
// transformed) result plus the secret values that were resolved, so the
// caller can scrub them before persisting anything.
func (e *HTTPExecutor) Execute(ctx context.Context, rawConfig json.RawMessage, args map[string]any, secrets SecretResolver, timeout time.Duration) (any, []string, error) {
	var cfg HTTPConfig
	if err := json.Unmarshal(rawConfig, &cfg); err != nil {
		return nil, nil, fmt.Errorf("http tool: invalid invocation config: %w", err)
	}
	if cfg.URL == "" {
		return nil, nil, fmt.Errorf("http tool: config is missing url")
	}
	method := strings.ToUpper(cfg.Method)
	if method == "" {
		method = http.MethodGet
	}

	tc := &templateContext{args: args, secrets: secrets}

	expandedURL, err := tc.expandString(ctx, cfg.URL)
	if err != nil {
		return nil, tc.resolved, err
	}
	target, err := url.Parse(stringify(expandedURL))
	if err != nil {
		return nil, tc.resolved, fmt.Errorf("http tool: invalid url: %w", err)
	}
	if target.Scheme != "http" && target.Scheme != "https" {
		return nil, tc.resolved, fmt.Errorf("http tool: unsupported scheme %q", target.Scheme)
	}

	if len(cfg.Query) > 0 {
		query := target.Query()
		for key, raw := range cfg.Query {
			value, err := tc.expandString(ctx, raw)
			if err != nil {
				return nil, tc.resolved, err
			}
			query.Set(key, stringify(value))
		}
		target.RawQuery = query.Encode()
	}

	var body io.Reader
	if cfg.Body != nil {
		expanded, err := tc.expandValue(ctx, cfg.Body)
		if err != nil {
			return nil, tc.resolved, err
		}
		encoded, err := json.Marshal(expanded)
		if err != nil {
			return nil, tc.resolved, fmt.Errorf("http tool: encode body: %w", err)
		}
		body = bytes.NewReader(encoded)
	}

	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, method, target.String(), body)
	if err != nil {
		return nil, tc.resolved, fmt.Errorf("http tool: build request: %w", err)
	}
	if cfg.Body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for key, raw := range cfg.Headers {
		value, err := tc.expandString(ctx, raw)
		if err != nil {
			return nil, tc.resolved, err
		}
		req.Header.Set(key, stringify(value))
	}

	resp, err := e.client.Do(req)
	if err != nil {
		return nil, tc.resolved, fmt.Errorf("http tool: request failed: %w", err)
	}
	defer resp.Body.Close()

	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxHTTPResponseBytes+1))
	if err != nil {
		return nil, tc.resolved, fmt.Errorf("http tool: read response: %w", err)
	}
	if len(payload) > maxHTTPResponseBytes {
		return nil, tc.resolved, fmt.Errorf("http tool: response exceeds %d bytes", maxHTTPResponseBytes)
	}

	var parsed any
	if len(payload) > 0 {
		if err := json.Unmarshal(payload, &parsed); err != nil {
			// Non-JSON upstream responses surface as a plain string.
			parsed = string(payload)
		}
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, tc.resolved, fmt.Errorf("http tool: upstream returned %d", resp.StatusCode)
	}

	if strings.TrimSpace(cfg.Transform) != "" {
		transformed, err := EvalExpression(ctx, cfg.Transform, map[string]any{"response": parsed, "args": args}, 0)
		if err != nil {
			return nil, tc.resolved, fmt.Errorf("http tool: transform: %w", err)
		}
		return transformed, tc.resolved, nil
	}
	return parsed, tc.resolved, nil
}

// blockPrivateAddress rejects dials to loopback, private, link-local (incl.
// the cloud metadata server), and other non-public ranges. Running in the
// dialer means it sees the resolved IP, which also defeats DNS rebinding.
func blockPrivateAddress(address string) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("http tool: invalid dial address %q", address)
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return fmt.Errorf("http tool: could not parse dial ip %q", host)
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() || ip.IsMulticast() {
		return fmt.Errorf("http tool: requests to internal address %s are not allowed", ip)
	}
	return nil
}
