package toolexec

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

// VersionSpec is the slice of a tool version the executor needs. Callers map
// it from their own tool_versions read model to keep this package decoupled
// from repository types.
type VersionSpec struct {
	ID                   string
	ToolSlug             string // native dispatch key for invocation_type='internal'
	InvocationType       string // http | expression | internal | mcp | ...
	InvocationConfigJSON json.RawMessage
	TimeoutMs            int
}

// ExpressionConfig is invocation_config_json for pure JS-expression tools
// (docs/tools-redesign.md §3): `expression` is evaluated with `args` bound.
type ExpressionConfig struct {
	Expression string `json:"expression"`
}

// MCPConfig is invocation_config_json for invocation_type "mcp": the catalog
// tool proxies a named tool on a registered remote MCP server.
type MCPConfig struct {
	ServerID       string `json:"serverId"`
	RemoteToolName string `json:"remoteToolName"`
}

// MCPInvoker executes a tool on a workspace's remote MCP server. The concrete
// implementation lives in internal/mcpclient; the executor only needs this
// slice to stay decoupled from transport and storage details.
type MCPInvoker interface {
	CallServerTool(ctx context.Context, workspaceID, serverID, toolName string, args map[string]any) (any, error)
}

type ExecuteRequest struct {
	WorkspaceID    string
	Version        VersionSpec
	Args           map[string]any
	BindingID      *string
	ConsumerType   *string
	ConsumerID     *string
	ConversationID *string
	OperationID    *string
}

type ExecuteResult struct {
	Run    Run
	Result any
}

type Executor struct {
	http     *HTTPExecutor
	registry *Registry
	runs     RunRecorder
	secrets  SecretResolver
	mcp      MCPInvoker
}

// NewExecutor wires the executor. mcp may be nil when MCP execution is not
// configured (e.g. no database pool); "mcp" tools then fail loudly.
func NewExecutor(http *HTTPExecutor, registry *Registry, runs RunRecorder, secrets SecretResolver, mcp MCPInvoker) Executor {
	return Executor{http: http, registry: registry, runs: runs, secrets: secrets, mcp: mcp}
}

// Execute dispatches by invocation type, then persists a scrubbed tool_runs
// row. The run insert failing is an error even when the tool call succeeded:
// an unauditable execution must not look successful.
func (e Executor) Execute(ctx context.Context, req ExecuteRequest) (ExecuteResult, error) {
	started := time.Now()
	result, secretValues, execErr := e.dispatch(ctx, req)
	latency := int(time.Since(started).Milliseconds())

	run := Run{
		WorkspaceID:    req.WorkspaceID,
		ToolVersionID:  req.Version.ID,
		BindingID:      req.BindingID,
		ConsumerType:   req.ConsumerType,
		ConsumerID:     req.ConsumerID,
		ConversationID: req.ConversationID,
		OperationID:    req.OperationID,
		Status:         "succeeded",
		LatencyMs:      &latency,
	}

	if args, err := json.Marshal(req.Args); err == nil {
		run.ArgsJSON = Scrub(args, secretValues)
	}
	if execErr != nil {
		run.Status = statusForError(ctx, execErr)
		message := execErr.Error()
		run.ErrorMessage = &message
	} else if encoded, err := json.Marshal(result); err == nil {
		run.ResultJSON = Scrub(encoded, secretValues)
	}

	recorded, _, recordErr := e.runs.Record(ctx, run)
	if recordErr != nil {
		return ExecuteResult{}, fmt.Errorf("record tool run: %w", recordErr)
	}
	if execErr != nil {
		return ExecuteResult{Run: recorded}, execErr
	}
	return ExecuteResult{Run: recorded, Result: result}, nil
}

func (e Executor) dispatch(ctx context.Context, req ExecuteRequest) (any, []string, error) {
	timeout := time.Duration(req.Version.TimeoutMs) * time.Millisecond
	switch req.Version.InvocationType {
	case "http":
		return e.http.Execute(ctx, req.Version.InvocationConfigJSON, req.Args, e.secrets, timeout)
	case "expression":
		var cfg ExpressionConfig
		if err := json.Unmarshal(req.Version.InvocationConfigJSON, &cfg); err != nil {
			return nil, nil, fmt.Errorf("expression tool: invalid invocation config: %w", err)
		}
		if cfg.Expression == "" {
			return nil, nil, fmt.Errorf("expression tool: config is missing expression")
		}
		result, err := EvalExpression(ctx, cfg.Expression, map[string]any{"args": req.Args}, timeout)
		return result, nil, err
	case "internal":
		return e.executeNative(ctx, req)
	case "mcp":
		return e.executeMCP(ctx, req, timeout)
	default:
		return nil, nil, fmt.Errorf("unsupported invocation type %q", req.Version.InvocationType)
	}
}

func (e Executor) executeMCP(ctx context.Context, req ExecuteRequest, timeout time.Duration) (any, []string, error) {
	var cfg MCPConfig
	if err := json.Unmarshal(req.Version.InvocationConfigJSON, &cfg); err != nil {
		return nil, nil, fmt.Errorf("mcp tool: invalid invocation config: %w", err)
	}
	if cfg.ServerID == "" || cfg.RemoteToolName == "" {
		return nil, nil, fmt.Errorf("mcp tool: config must set serverId and remoteToolName")
	}
	if e.mcp == nil {
		return nil, nil, fmt.Errorf("mcp execution is not configured")
	}

	if timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	result, err := e.mcp.CallServerTool(ctx, req.WorkspaceID, cfg.ServerID, cfg.RemoteToolName, req.Args)
	// The invoker never returns raw secret values, so nothing to scrub.
	return result, nil, err
}

func (e Executor) executeNative(ctx context.Context, req ExecuteRequest) (any, []string, error) {
	if req.Version.ToolSlug == "" {
		return nil, nil, fmt.Errorf("native tool: version spec is missing tool slug")
	}
	if e.registry == nil {
		return nil, nil, fmt.Errorf("native tool: no registry configured")
	}
	tool, ok := e.registry.Get(req.Version.ToolSlug)
	if !ok {
		return nil, nil, fmt.Errorf("native tool %q is not registered", req.Version.ToolSlug)
	}
	result, err := tool.Execute(ctx, req.WorkspaceID, req.Args)
	return result, nil, err
}

func statusForError(ctx context.Context, err error) string {
	if ctx.Err() != nil {
		return "timed_out"
	}
	return "failed"
}
