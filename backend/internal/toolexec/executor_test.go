package toolexec

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestExecutorExpressionToolRecordsRun(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	toolVersionID := seedTool(t, pool, ws, "expression", `{"expression":"args.a + args.b"}`)

	executor := NewExecutor(NewHTTPExecutor(true), NewRegistry(), NewRunRecorder(pool), UnconfiguredResolver{})
	result, err := executor.Execute(ctx, ExecuteRequest{
		WorkspaceID: ws,
		Version:     VersionSpec{ID: toolVersionID, InvocationType: "expression", InvocationConfigJSON: []byte(`{"expression":"args.a + args.b"}`), TimeoutMs: 500},
		Args:        map[string]any{"a": float64(2), "b": float64(3)},
	})
	if err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if result.Result != float64(5) {
		t.Fatalf("result = %#v, want 5", result.Result)
	}

	var status string
	var latency *int
	if err := pool.QueryRow(ctx, `SELECT status, latency_ms FROM tool_runs WHERE id=$1`, result.Run.ID).Scan(&status, &latency); err != nil {
		t.Fatalf("read tool_run: %v", err)
	}
	if status != "succeeded" || latency == nil {
		t.Fatalf("run = (%s, %v), want succeeded with latency", status, latency)
	}
}

func TestExecutorRecordsFailedRun(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	toolVersionID := seedTool(t, pool, ws, "expression", `{"expression":"missing.field"}`)

	executor := NewExecutor(NewHTTPExecutor(true), NewRegistry(), NewRunRecorder(pool), UnconfiguredResolver{})
	_, err := executor.Execute(ctx, ExecuteRequest{
		WorkspaceID: ws,
		Version:     VersionSpec{ID: toolVersionID, InvocationType: "expression", InvocationConfigJSON: []byte(`{"expression":"missing.field"}`), TimeoutMs: 500},
		Args:        map[string]any{},
	})
	if err == nil {
		t.Fatal("Execute() error = nil, want expression failure")
	}

	var status, message string
	if err := pool.QueryRow(ctx, `SELECT status, COALESCE(error_message,'') FROM tool_runs WHERE tool_version_id=$1`, toolVersionID).Scan(&status, &message); err != nil {
		t.Fatalf("read tool_run: %v", err)
	}
	if status != "failed" || message == "" {
		t.Fatalf("run = (%s, %q), want failed with message", status, message)
	}
}

func TestExecutorOperationIDIsIdempotent(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	toolVersionID := seedTool(t, pool, ws, "expression", `{"expression":"1"}`)
	opID := "op-" + ws

	recorder := NewRunRecorder(pool)
	first, inserted, err := recorder.Record(ctx, Run{WorkspaceID: ws, ToolVersionID: toolVersionID, Status: "succeeded", OperationID: &opID})
	if err != nil || !inserted {
		t.Fatalf("first Record() = (%v, %v, %v), want inserted", first.ID, inserted, err)
	}
	_, insertedAgain, err := recorder.Record(ctx, Run{WorkspaceID: ws, ToolVersionID: toolVersionID, Status: "succeeded", OperationID: &opID})
	if err != nil {
		t.Fatalf("second Record() error = %v", err)
	}
	if insertedAgain {
		t.Fatal("second Record() inserted a duplicate operation")
	}
}

func TestScrub(t *testing.T) {
	payload := json.RawMessage(`{"auth":"Bearer sk-secret","note":"ok"}`)
	scrubbed := string(Scrub(payload, []string{"sk-secret"}))
	if strings.Contains(scrubbed, "sk-secret") {
		t.Fatalf("scrubbed payload still contains secret: %s", scrubbed)
	}
	if !strings.Contains(scrubbed, "***") {
		t.Fatalf("scrubbed payload missing mask: %s", scrubbed)
	}
}

func seedTool(t *testing.T, pool *pgxpool.Pool, ws, invocationType, config string) string {
	t.Helper()
	ctx := context.Background()
	toolID, err := id.New("tool")
	if err != nil {
		t.Fatalf("new tool id: %v", err)
	}
	versionID, err := id.New("toolver")
	if err != nil {
		t.Fatalf("new version id: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO tools (id, workspace_id, slug, name, status, owner, tags)
		VALUES ($1, $2, $1, 'Seed Tool', 'enabled', 'test', '{}')
	`, toolID, ws)
	if err != nil {
		t.Fatalf("seed tool: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO tool_versions (id, tool_id, version, invocation_type, invocation_config_json, published_at)
		VALUES ($1, $2, 1, $3, $4, NOW())
	`, versionID, toolID, invocationType, config)
	if err != nil {
		t.Fatalf("seed tool version: %v", err)
	}
	return versionID
}
