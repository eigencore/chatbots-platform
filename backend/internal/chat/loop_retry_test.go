package chat

import (
	"context"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

// flakyStep scripts one provider attempt: events emitted (as if streamed),
// then either an error or a successful result.
type flakyStep struct {
	events []llmruntime.StreamEvent
	result llmruntime.ChatResult
	err    error
}

type flakyProvider struct {
	steps []flakyStep
	calls int
}

func (p *flakyProvider) ID() string { return "fake" }

func (p *flakyProvider) Chat(_ context.Context, _ llmruntime.ChatRequest, onEvent func(llmruntime.StreamEvent)) (llmruntime.ChatResult, error) {
	if p.calls >= len(p.steps) {
		return llmruntime.ChatResult{}, &llmruntime.ProviderError{Provider: "fake", Status: 400, Message: "script exhausted"}
	}
	step := p.steps[p.calls]
	p.calls++
	if onEvent != nil {
		for _, event := range step.events {
			onEvent(event)
		}
	}
	if step.err != nil {
		return llmruntime.ChatResult{}, step.err
	}
	if onEvent != nil {
		for _, part := range step.result.Parts {
			if part.Type == "text" {
				onEvent(llmruntime.StreamEvent{Type: "text_delta", Delta: part.Text})
			}
		}
	}
	return step.result, nil
}

func shrinkBackoff(t *testing.T) {
	t.Helper()
	previous := retryBaseDelay
	retryBaseDelay = time.Millisecond
	t.Cleanup(func() { retryBaseDelay = previous })
}

func runRetryLoop(t *testing.T, provider *flakyProvider) ([]capturedEvent, Conversation, Loop, error) {
	t.Helper()
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	loop, conversation := newLoopFixture(t, pool, workspaceID, provider)
	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "hi"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}
	var events []capturedEvent
	err := loop.Run(ctx, conversation, captureEmitter(&events))
	return events, conversation, loop, err
}

func TestLoopRetriesTransientProviderError(t *testing.T) {
	shrinkBackoff(t)
	provider := &flakyProvider{steps: []flakyStep{
		{err: &llmruntime.ProviderError{Provider: "fake", Status: 529, Message: "overloaded"}},
		{err: &llmruntime.ProviderError{Provider: "fake", Status: 429, Message: "rate limited", RetryAfter: 2 * time.Millisecond}},
		{result: llmruntime.ChatResult{
			Parts: []llmruntime.Part{{Type: "text", Text: "hello"}}, StopReason: "end_turn",
			InputTokens: 5, OutputTokens: 3,
		}},
	}}

	events, conversation, loop, err := runRetryLoop(t, provider)
	if err != nil {
		t.Fatalf("Run: %v (retries should have recovered)", err)
	}
	if provider.calls != 3 {
		t.Fatalf("provider calls = %d, want 3", provider.calls)
	}

	// One message_start, no duplicated deltas, no error event.
	var starts, deltas, errs int
	for _, event := range events {
		switch event.event {
		case "message_start":
			starts++
		case "text_delta":
			deltas++
		case "error":
			errs++
		}
	}
	if starts != 1 || deltas != 1 || errs != 0 {
		t.Fatalf("events = starts:%d deltas:%d errors:%d, want 1/1/0", starts, deltas, errs)
	}

	// Every attempt (2 failed + 1 ok) is traced in llm_calls.
	pool := testdb.Pool(t)
	var total, failed int
	if err := pool.QueryRow(context.Background(), `
		SELECT COUNT(*), COUNT(*) FILTER (WHERE error IS NOT NULL)
		FROM llm_calls WHERE conversation_id = $1
	`, conversation.ID).Scan(&total, &failed); err != nil {
		t.Fatalf("query llm_calls: %v", err)
	}
	if total != 3 || failed != 2 {
		t.Fatalf("llm_calls = %d total / %d failed, want 3/2", total, failed)
	}
	_ = loop
}

func TestLoopDoesNotRetryOncePartialTextStreamed(t *testing.T) {
	shrinkBackoff(t)
	provider := &flakyProvider{steps: []flakyStep{
		{
			events: []llmruntime.StreamEvent{{Type: "text_delta", Delta: "Hel"}},
			err:    &llmruntime.ProviderError{Provider: "fake", Status: 500, Message: "mid-stream failure"},
		},
		{result: llmruntime.ChatResult{Parts: []llmruntime.Part{{Type: "text", Text: "never used"}}, StopReason: "end_turn"}},
	}}

	events, _, _, err := runRetryLoop(t, provider)
	if err == nil {
		t.Fatal("Run should fail: retrying after partial output would duplicate text")
	}
	if provider.calls != 1 {
		t.Fatalf("provider calls = %d, want 1 (no retry after partial stream)", provider.calls)
	}
	for _, event := range events {
		if event.event == "text_delta" {
			if delta, _ := event.payload["delta"].(string); delta != "Hel" {
				t.Fatalf("unexpected delta %q", delta)
			}
		}
	}
}

func TestLoopDoesNotRetryPermanentErrors(t *testing.T) {
	shrinkBackoff(t)
	provider := &flakyProvider{steps: []flakyStep{
		{err: &llmruntime.ProviderError{Provider: "fake", Status: 401, Message: "bad key"}},
		{result: llmruntime.ChatResult{Parts: []llmruntime.Part{{Type: "text", Text: "never"}}, StopReason: "end_turn"}},
	}}

	_, _, _, err := runRetryLoop(t, provider)
	if err == nil {
		t.Fatal("Run should fail on a permanent provider error")
	}
	if provider.calls != 1 {
		t.Fatalf("provider calls = %d, want 1 (401 is not retryable)", provider.calls)
	}
}

func TestLoopRetryBudgetExhausted(t *testing.T) {
	shrinkBackoff(t)
	transient := flakyStep{err: &llmruntime.ProviderError{Provider: "fake", Status: 503, Message: "unavailable"}}
	provider := &flakyProvider{steps: []flakyStep{transient, transient, transient, transient}}

	_, _, _, err := runRetryLoop(t, provider)
	if err == nil {
		t.Fatal("Run should fail once attempts are exhausted")
	}
	if provider.calls != defaultProviderMaxAttempts {
		t.Fatalf("provider calls = %d, want %d (max attempts)", provider.calls, defaultProviderMaxAttempts)
	}
}

func TestRetryDelayHonorsRetryAfter(t *testing.T) {
	shrinkBackoff(t)
	err := &llmruntime.ProviderError{Status: 429, RetryAfter: 250 * time.Millisecond}
	if got := retryDelay(1, err); got < 250*time.Millisecond {
		t.Fatalf("retryDelay = %v, want >= provider Retry-After (250ms)", got)
	}
	opaque := &llmruntime.ProviderError{Status: 503}
	if got := retryDelay(1, opaque); got < retryBaseDelay || got > 2*retryBaseDelay {
		t.Fatalf("retryDelay = %v, want within [base, 2*base] jitter window", got)
	}
}
