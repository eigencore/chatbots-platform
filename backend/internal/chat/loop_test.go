package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/agents"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/llmtrace"
	"github.com/aleon/chatbots-platform/backend/internal/prompts"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/aleon/chatbots-platform/backend/internal/tools"
	"github.com/jackc/pgx/v5/pgxpool"
)

// fakeProvider replays scripted results and records the requests it saw.
type fakeProvider struct {
	results  []llmruntime.ChatResult
	requests []llmruntime.ChatRequest
	calls    int
}

func (p *fakeProvider) ID() string { return "fake" }

func (p *fakeProvider) Chat(_ context.Context, req llmruntime.ChatRequest, onEvent func(llmruntime.StreamEvent)) (llmruntime.ChatResult, error) {
	p.requests = append(p.requests, req)
	if p.calls >= len(p.results) {
		return llmruntime.ChatResult{}, fmt.Errorf("fake provider called %d times, scripted %d", p.calls+1, len(p.results))
	}
	result := p.results[p.calls]
	p.calls++
	if onEvent != nil {
		for _, part := range result.Parts {
			switch part.Type {
			case "text":
				onEvent(llmruntime.StreamEvent{Type: "text_delta", Delta: part.Text})
			case "tool_use":
				onEvent(llmruntime.StreamEvent{Type: "tool_use_start", ToolUseID: part.ID, ToolName: part.Name})
			}
		}
	}
	return result, nil
}

type capturedEvent struct {
	event   string
	payload map[string]any
}

// captureEmitter is safe for concurrent use, mirroring the SSE stream's
// mutex-serialized send (tool results are emitted from parallel goroutines).
func captureEmitter(events *[]capturedEvent) Emitter {
	var mu sync.Mutex
	return func(event string, payload any) {
		encoded, _ := json.Marshal(payload)
		decoded := map[string]any{}
		_ = json.Unmarshal(encoded, &decoded)
		mu.Lock()
		defer mu.Unlock()
		*events = append(*events, capturedEvent{event: event, payload: decoded})
	}
}

func newLoopFixture(t *testing.T, pool *pgxpool.Pool, workspaceID string, provider llmruntime.Provider) (Loop, Conversation) {
	loop, conversation, _ := newLoopFixtureWithRegistry(t, pool, workspaceID, provider, toolexec.NewRegistry())
	return loop, conversation
}

func newLoopFixtureWithRegistry(t *testing.T, pool *pgxpool.Pool, workspaceID string,
	provider llmruntime.Provider, registry *toolexec.Registry) (Loop, Conversation, agents.Agent) {
	t.Helper()
	ctx := context.Background()

	promptsRepo := prompts.NewRepository(pool)
	prompt, _, _, err := promptsRepo.Create(ctx, workspaceID, prompts.UpsertPromptRequest{
		Name:     "Loop Prompt",
		Template: "You are a terse calculator assistant.",
	}, prompts.Actor{ID: "test", Email: "test@example.com"})
	if err != nil {
		t.Fatalf("create prompt: %v", err)
	}

	toolsRepo := tools.NewRepository(pool)
	toolReq := tools.CreateToolRequest{Name: "Adder", Slug: "adder", Description: "Adds a and b"}
	toolReq.Version.InvocationType = "expression"
	toolReq.Version.InvocationConfigJSON = json.RawMessage(`{"expression":"args.a + args.b"}`)
	toolReq.Version.InputSchemaJSON = json.RawMessage(`{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}`)
	tool, err := toolsRepo.Create(ctx, workspaceID, toolReq)
	if err != nil {
		t.Fatalf("create tool: %v", err)
	}

	agentsRepo := agents.NewRepository(pool)
	agentReq := agents.CreateAgentRequest{Name: "Calculator", Slug: "calculator"}
	agentReq.Version.ModelID = "fake/model-1"
	agentReq.Version.PromptRef = prompt.ID
	agentReq.Version.MaxSteps = 3
	agent, err := agentsRepo.Create(ctx, workspaceID, agentReq)
	if err != nil {
		t.Fatalf("create agent: %v", err)
	}

	if _, err := pool.Exec(ctx, `
		INSERT INTO agent_capabilities (id, agent_version_id, capability_type, capability_id)
		VALUES ('cap-' || $1, $1, 'tool', $2)
	`, agent.LatestVersion.ID, tool.ID); err != nil {
		t.Fatalf("bind capability: %v", err)
	}

	repo := NewRepository(pool)
	conversation, err := repo.Create(ctx, workspaceID, CreateConversationRequest{AgentID: agent.ID, Title: "test"})
	if err != nil {
		t.Fatalf("create conversation: %v", err)
	}

	executor := toolexec.NewExecutor(
		toolexec.NewHTTPExecutor(false), registry,
		toolexec.NewRunRecorder(pool), toolexec.UnconfiguredResolver{}, nil,
	)
	loop := NewLoop(repo, agentsRepo, llmruntime.ProviderSet{"fake": provider},
		executor, llmtrace.NewRecorder(pool), slog.New(slog.NewTextHandler(io.Discard, nil)), LoopConfig{})
	return loop, conversation, agent
}

func TestLoopRunsToolsAndPersists(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{
			Parts: []llmruntime.Part{
				{Type: "text", Text: "Let me add those."},
				{Type: "tool_use", ID: "call_1", Name: "adder", Input: json.RawMessage(`{"a":2,"b":3}`)},
			},
			StopReason: "tool_use", InputTokens: 11, OutputTokens: 7,
		},
		{
			Parts:      []llmruntime.Part{{Type: "text", Text: "The answer is 5."}},
			StopReason: "end_turn", InputTokens: 21, OutputTokens: 9,
		},
	}}

	loop, conversation := newLoopFixture(t, pool, workspaceID, provider)
	repo := loop.repo

	if _, err := repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "add 2 and 3"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}

	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}

	t.Run("system prompt and tools reach the provider", func(t *testing.T) {
		if len(provider.requests) != 2 {
			t.Fatalf("provider calls = %d, want 2", len(provider.requests))
		}
		first := provider.requests[0]
		if first.System != "You are a terse calculator assistant." {
			t.Fatalf("system = %q", first.System)
		}
		if len(first.Tools) != 1 || first.Tools[0].Name != "adder" {
			t.Fatalf("tools = %+v, want adder", first.Tools)
		}
		// Second call must include the tool result in history.
		second := provider.requests[1]
		last := second.Messages[len(second.Messages)-1]
		if last.Role != "tool" || len(last.Parts) != 1 || last.Parts[0].Type != "tool_result" {
			t.Fatalf("last history message = %+v, want tool_result", last)
		}
		if string(last.Parts[0].Content) != "5" {
			t.Fatalf("tool result content = %s, want 5", last.Parts[0].Content)
		}
	})

	t.Run("event sequence", func(t *testing.T) {
		var names []string
		for _, event := range events {
			names = append(names, event.event)
		}
		want := []string{
			"message_start", "text_delta", "tool_use_start", "usage", "message_end",
			"tool_result",
			"message_start", "text_delta", "usage", "message_end",
		}
		if len(names) != len(want) {
			t.Fatalf("events = %v, want %v", names, want)
		}
		for i := range want {
			if names[i] != want[i] {
				t.Fatalf("event[%d] = %q, want %q (all: %v)", i, names[i], want[i], names)
			}
		}
	})

	t.Run("messages persisted in order", func(t *testing.T) {
		messages, err := repo.Messages(ctx, workspaceID, conversation.ID)
		if err != nil {
			t.Fatalf("Messages: %v", err)
		}
		var roles []string
		for _, message := range messages {
			roles = append(roles, message.Role)
		}
		want := []string{"user", "assistant", "tool", "assistant"}
		if len(roles) != len(want) {
			t.Fatalf("roles = %v, want %v", roles, want)
		}
		final := messages[len(messages)-1]
		if final.StopReason == nil || *final.StopReason != "end_turn" {
			t.Fatalf("final stopReason = %v, want end_turn", final.StopReason)
		}
		if final.Model == nil || *final.Model != "fake/model-1" {
			t.Fatalf("final model = %v", final.Model)
		}
	})

	t.Run("llm_calls traced per provider call", func(t *testing.T) {
		var count int
		var totalInput int
		err := pool.QueryRow(ctx, `
			SELECT COUNT(*), COALESCE(SUM(input_tokens), 0) FROM llm_calls WHERE conversation_id = $1
		`, conversation.ID).Scan(&count, &totalInput)
		if err != nil {
			t.Fatalf("query llm_calls: %v", err)
		}
		if count != 2 || totalInput != 32 {
			t.Fatalf("llm_calls count=%d totalInput=%d, want 2 and 32", count, totalInput)
		}
	})

	t.Run("tool run audited", func(t *testing.T) {
		var status string
		err := pool.QueryRow(ctx, `
			SELECT status FROM tool_runs WHERE conversation_id = $1
		`, conversation.ID).Scan(&status)
		if err != nil {
			t.Fatalf("query tool_runs: %v", err)
		}
		if status != "succeeded" {
			t.Fatalf("tool run status = %q, want succeeded", status)
		}
	})
}

func TestLoopToolErrorsBecomeToolResults(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{
			Parts:      []llmruntime.Part{{Type: "tool_use", ID: "call_1", Name: "no-such-tool", Input: json.RawMessage(`{}`)}},
			StopReason: "tool_use",
		},
		{
			Parts:      []llmruntime.Part{{Type: "text", Text: "I could not use that tool."}},
			StopReason: "end_turn",
		},
	}}

	loop, conversation := newLoopFixture(t, pool, workspaceID, provider)
	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "hi"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}

	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}

	var sawErrorResult bool
	for _, event := range events {
		if event.event == "tool_result" {
			if isError, _ := event.payload["isError"].(bool); isError {
				sawErrorResult = true
			}
		}
	}
	if !sawErrorResult {
		t.Fatal("expected an isError tool_result event for an unknown tool")
	}
}

func TestLoopMaxStepsExhausted(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	// Always asks for another tool call: must stop after maxSteps (3).
	toolStep := llmruntime.ChatResult{
		Parts:      []llmruntime.Part{{Type: "tool_use", ID: "loop", Name: "adder", Input: json.RawMessage(`{"a":1,"b":1}`)}},
		StopReason: "tool_use",
	}
	provider := &fakeProvider{results: []llmruntime.ChatResult{toolStep, toolStep, toolStep}}

	loop, conversation := newLoopFixture(t, pool, workspaceID, provider)
	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "loop forever"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}

	var events []capturedEvent
	err := loop.Run(ctx, conversation, captureEmitter(&events))
	if err == nil {
		t.Fatal("Run should fail when maxSteps is exhausted")
	}
	if provider.calls != 3 {
		t.Fatalf("provider calls = %d, want 3 (maxSteps)", provider.calls)
	}
}
