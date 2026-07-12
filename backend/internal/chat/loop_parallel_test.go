package chat

import (
	"context"
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/aleon/chatbots-platform/backend/internal/tools"
	"github.com/jackc/pgx/v5/pgxpool"
)

// scriptedNative is a registry-backed native tool with programmable behavior
// and concurrency accounting.
type scriptedNative struct {
	slug    string
	sleep   time.Duration
	fail    bool
	running *atomic.Int32
	peak    *atomic.Int32
}

func (n scriptedNative) Definition() toolexec.NativeDefinition {
	return toolexec.NativeDefinition{
		Slug: n.slug, Name: n.slug, Description: "test native tool",
		InputSchema: json.RawMessage(`{"type":"object"}`),
	}
}

func (n scriptedNative) Execute(ctx context.Context, _ string, _ map[string]any) (any, error) {
	if n.running != nil {
		current := n.running.Add(1)
		defer n.running.Add(-1)
		for {
			peak := n.peak.Load()
			if current <= peak || n.peak.CompareAndSwap(peak, current) {
				break
			}
		}
	}
	if n.sleep > 0 {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(n.sleep):
		}
	}
	if n.fail {
		return nil, errors.New("scripted failure")
	}
	return map[string]any{"tool": n.slug, "ok": true}, nil
}

// bindNativeTool creates a workspace catalog row (invocation_type internal)
// and attaches it to the agent version.
func bindNativeTool(t *testing.T, pool *pgxpool.Pool, ws, agentVersionID, slug string) {
	t.Helper()
	ctx := context.Background()
	req := tools.CreateToolRequest{Name: slug, Slug: slug}
	req.Version.InvocationType = "internal"
	tool, err := tools.NewRepository(pool).Create(ctx, ws, req)
	if err != nil {
		t.Fatalf("create tool %s: %v", slug, err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO agent_capabilities (id, agent_version_id, capability_type, capability_id)
		VALUES ('cap-' || $3, $1, 'tool', $2)
	`, agentVersionID, tool.ID, slug+"-"+agentVersionID); err != nil {
		t.Fatalf("bind tool %s: %v", slug, err)
	}
}

func TestLoopRunsToolCallsInParallel(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	var running, peak atomic.Int32
	registry := toolexec.NewRegistry()
	// The short sleeps keep the fast tools inside the measurement window so
	// the peak-concurrency assertion is not scheduling-dependent.
	slow := scriptedNative{slug: "slow-tool", sleep: 250 * time.Millisecond, running: &running, peak: &peak}
	failing := scriptedNative{slug: "fail-tool", fail: true, sleep: 50 * time.Millisecond, running: &running, peak: &peak}
	fast := scriptedNative{slug: "fast-tool", sleep: 50 * time.Millisecond, running: &running, peak: &peak}
	for _, n := range []scriptedNative{slow, failing, fast} {
		if err := registry.Register(n); err != nil {
			t.Fatalf("register %s: %v", n.slug, err)
		}
	}

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{
			Parts: []llmruntime.Part{
				// Slow first: persisted order must match this, even though its
				// result is emitted last.
				{Type: "tool_use", ID: "call_slow", Name: "slow-tool", Input: json.RawMessage(`{}`)},
				{Type: "tool_use", ID: "call_fail", Name: "fail-tool", Input: json.RawMessage(`{}`)},
				{Type: "tool_use", ID: "call_fast", Name: "fast-tool", Input: json.RawMessage(`{}`)},
			},
			StopReason: "tool_use",
		},
		{
			Parts:      []llmruntime.Part{{Type: "text", Text: "done"}},
			StopReason: "end_turn",
		},
	}}

	loop, conversation, agent := newLoopFixtureWithRegistry(t, pool, ws, provider, registry)
	for _, slug := range []string{"slow-tool", "fail-tool", "fast-tool"} {
		bindNativeTool(t, pool, ws, agent.LatestVersion.ID, slug)
	}

	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "go"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}

	started := time.Now()
	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}
	elapsed := time.Since(started)

	t.Run("tools actually overlapped", func(t *testing.T) {
		if peak.Load() < 2 {
			t.Fatalf("peak concurrency = %d, want >= 2", peak.Load())
		}
		// Serial execution would take >= 250ms just for the slow tool plus
		// provider bookkeeping; parallel keeps the whole turn close to it.
		if elapsed > 2*time.Second {
			t.Fatalf("turn took %v, expected parallel execution", elapsed)
		}
	})

	t.Run("results emitted as they finish, slow one last", func(t *testing.T) {
		var order []string
		for _, event := range events {
			if event.event == "tool_result" {
				id, _ := event.payload["toolUseId"].(string)
				order = append(order, id)
			}
		}
		if len(order) != 3 {
			t.Fatalf("tool_result events = %v, want 3", order)
		}
		if order[len(order)-1] != "call_slow" {
			t.Fatalf("emission order = %v, want the slow tool last", order)
		}
	})

	t.Run("one failure does not abort the others", func(t *testing.T) {
		byID := map[string]bool{}
		for _, event := range events {
			if event.event == "tool_result" {
				id, _ := event.payload["toolUseId"].(string)
				isError, _ := event.payload["isError"].(bool)
				byID[id] = isError
			}
		}
		if !byID["call_fail"] {
			t.Fatal("fail-tool result should be isError")
		}
		if byID["call_slow"] || byID["call_fast"] {
			t.Fatalf("healthy tools flagged as errors: %v", byID)
		}
	})

	t.Run("persisted parts keep the tool_use order", func(t *testing.T) {
		messages, err := loop.repo.Messages(ctx, ws, conversation.ID)
		if err != nil {
			t.Fatalf("Messages: %v", err)
		}
		var toolParts []llmruntime.Part
		for _, message := range messages {
			if message.Role == "tool" {
				if err := json.Unmarshal(message.ContentJSON, &toolParts); err != nil {
					t.Fatalf("decode tool message: %v", err)
				}
			}
		}
		want := []string{"call_slow", "call_fail", "call_fast"}
		if len(toolParts) != len(want) {
			t.Fatalf("persisted parts = %d, want %d", len(toolParts), len(want))
		}
		for i, part := range toolParts {
			if part.ToolUseID != want[i] {
				t.Fatalf("persisted order = %v at %d, want %v", part.ToolUseID, i, want)
			}
		}
		// The provider's second request must see the same deterministic order.
		second := provider.requests[1]
		last := second.Messages[len(second.Messages)-1]
		for i, part := range last.Parts {
			if part.ToolUseID != want[i] {
				t.Fatalf("history order = %v at %d, want %v", part.ToolUseID, i, want)
			}
		}
	})
}

func TestLoopToolConcurrencyIsBounded(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	var running, peak atomic.Int32
	registry := toolexec.NewRegistry()
	for _, slug := range []string{"bounded-a", "bounded-b", "bounded-c"} {
		if err := registry.Register(scriptedNative{
			slug: slug, sleep: 50 * time.Millisecond, running: &running, peak: &peak,
		}); err != nil {
			t.Fatalf("register %s: %v", slug, err)
		}
	}

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{
			Parts: []llmruntime.Part{
				{Type: "tool_use", ID: "a", Name: "bounded-a", Input: json.RawMessage(`{}`)},
				{Type: "tool_use", ID: "b", Name: "bounded-b", Input: json.RawMessage(`{}`)},
				{Type: "tool_use", ID: "c", Name: "bounded-c", Input: json.RawMessage(`{}`)},
			},
			StopReason: "tool_use",
		},
		{Parts: []llmruntime.Part{{Type: "text", Text: "done"}}, StopReason: "end_turn"},
	}}

	loop, conversation, agent := newLoopFixtureWithRegistry(t, pool, ws, provider, registry)
	loop.cfg.ToolConcurrency = 1
	for _, slug := range []string{"bounded-a", "bounded-b", "bounded-c"} {
		bindNativeTool(t, pool, ws, agent.LatestVersion.ID, slug)
	}

	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "go"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}
	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if peak.Load() != 1 {
		t.Fatalf("peak concurrency = %d, want exactly 1 with CHAT_TOOL_CONCURRENCY=1", peak.Load())
	}
}

// TestExecuteToolsFailsFastWhenContextCanceled: a canceled stream context
// must not leave goroutines queued behind the semaphore — every tool_use
// still gets an isError tool_result (isolated-failure pattern).
func TestExecuteToolsFailsFastWhenContextCanceled(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	registry := toolexec.NewRegistry()
	for _, slug := range []string{"cancel-a", "cancel-b", "cancel-c"} {
		if err := registry.Register(scriptedNative{slug: slug, sleep: 5 * time.Second}); err != nil {
			t.Fatalf("register %s: %v", slug, err)
		}
	}

	provider := &fakeProvider{}
	loop, conversation, agent := newLoopFixtureWithRegistry(t, pool, ws, provider, registry)
	loop.cfg.ToolConcurrency = 1
	for _, slug := range []string{"cancel-a", "cancel-b", "cancel-c"} {
		bindNativeTool(t, pool, ws, agent.LatestVersion.ID, slug)
	}
	specs, err := loop.repo.AgentTools(ctx, agent.LatestVersion.ID)
	if err != nil {
		t.Fatalf("AgentTools: %v", err)
	}
	specBySlug := map[string]AgentToolSpec{}
	for _, spec := range specs {
		specBySlug[spec.Slug] = spec
	}

	uses := []llmruntime.Part{
		{Type: "tool_use", ID: "a", Name: "cancel-a", Input: json.RawMessage(`{}`)},
		{Type: "tool_use", ID: "b", Name: "cancel-b", Input: json.RawMessage(`{}`)},
		{Type: "tool_use", ID: "c", Name: "cancel-c", Input: json.RawMessage(`{}`)},
	}

	canceled, cancel := context.WithCancel(ctx)
	cancel()

	var events []capturedEvent
	started := time.Now()
	results := loop.executeTools(canceled, conversation, specBySlug, uses, captureEmitter(&events))
	elapsed := time.Since(started)

	// Serial execution of three 5s tools would take 15s; canceled context
	// must return almost immediately.
	if elapsed > 2*time.Second {
		t.Fatalf("executeTools took %v with a canceled context", elapsed)
	}
	if len(results) != 3 {
		t.Fatalf("results = %d, want 3", len(results))
	}
	for i, part := range results {
		if part.Type != "tool_result" || !part.IsError {
			t.Fatalf("result %d = %+v, want an isError tool_result", i, part)
		}
	}
	var resultEvents int
	for _, event := range events {
		if event.event == "tool_result" {
			resultEvents++
		}
	}
	if resultEvents != 3 {
		t.Fatalf("tool_result events = %d, want 3", resultEvents)
	}
}
