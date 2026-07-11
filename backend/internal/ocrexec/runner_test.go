package ocrexec

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/jackc/pgx/v5/pgxpool"
)

type fakeProvider struct {
	id      string
	result  ExtractResult
	err     error
	calls   int
	lastReq ExtractRequest
}

func (f *fakeProvider) ID() string { return f.id }
func (f *fakeProvider) Extract(_ context.Context, req ExtractRequest) (ExtractResult, error) {
	f.calls++
	f.lastReq = req
	if f.err != nil {
		return ExtractResult{}, f.err
	}
	return f.result, nil
}

func TestSplitModelID(t *testing.T) {
	tests := []struct {
		input        string
		wantProvider string
		wantModel    string
		wantErr      bool
	}{
		{input: "anthropic/claude-sonnet-5", wantProvider: "anthropic", wantModel: "claude-sonnet-5"},
		{input: "openai/gpt-4.1", wantProvider: "openai", wantModel: "gpt-4.1"},
		{input: "claude-sonnet-5", wantErr: true},
		{input: "/model", wantErr: true},
		{input: "provider/", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.input, func(t *testing.T) {
			provider, model, err := SplitModelID(tt.input)
			if (err != nil) != tt.wantErr {
				t.Fatalf("SplitModelID(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			}
			if err == nil && (provider != tt.wantProvider || model != tt.wantModel) {
				t.Fatalf("SplitModelID(%q) = (%q, %q)", tt.input, provider, model)
			}
		})
	}
}

func seedRun(t *testing.T, pool *pgxpool.Pool, ws string, providerConfig, fallbackPolicy string) string {
	t.Helper()
	ctx := context.Background()
	extractorID, _ := id.New("ocr")
	versionID, _ := id.New("ocrver")
	runID, _ := id.New("ocrrun")

	if _, err := pool.Exec(ctx, `
		INSERT INTO ocr_extractors (id, workspace_id, slug, name, status, owner, tags)
		VALUES ($1, $2, $1, 'Test Extractor', 'enabled', 'test', '{}')
	`, extractorID, ws); err != nil {
		t.Fatalf("seed extractor: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO ocr_extractor_versions (id, extractor_id, version, provider, provider_config_json, output_schema_json, prompt_template, fallback_policy_json, published_at)
		VALUES ($1, $2, 1, 'llm_vision', $3, '{"type":"object","properties":{"total":{"type":"number"}}}', 'Extract the total.', $4, NOW())
	`, versionID, extractorID, providerConfig, fallbackPolicy); err != nil {
		t.Fatalf("seed version: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO ocr_runs (id, workspace_id, extractor_version_id, source_type, source_uri, status, provider)
		VALUES ($1, $2, $3, 'url', 'https://example.com/doc.png', 'queued', 'llm_vision')
	`, runID, ws, versionID); err != nil {
		t.Fatalf("seed run: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM ocr_extractor_versions WHERE id=$1`, versionID)
	})
	return runID
}

func newTestRunner(pool *pgxpool.Pool, providers ...VisionProvider) *Runner {
	runner := NewRunner(pool, NewProviderSet(providers...))
	runner.fetch = func(context.Context, string) (string, string, error) {
		return "image/png", "ZmFrZQ==", nil
	}
	return runner
}

func TestRunnerSuccessPersistsMetricsAndCost(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	runID := seedRun(t, pool, ws, `{"model":"anthropic/claude-haiku-4-5"}`, `{}`)
	provider := &fakeProvider{id: "anthropic", result: ExtractResult{
		OutputJSON:   json.RawMessage(`{"total": 99.5}`),
		InputTokens:  2_000_000,
		OutputTokens: 1_000_000,
	}}

	if err := newTestRunner(pool, provider).Execute(ctx, runID, false); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}

	var status, modelID string
	var inputTokens, outputTokens int
	var cost float64
	err := pool.QueryRow(ctx, `
		SELECT status, model_id, input_tokens, output_tokens, cost_usd FROM ocr_runs WHERE id=$1
	`, runID).Scan(&status, &modelID, &inputTokens, &outputTokens, &cost)
	if err != nil {
		t.Fatalf("read run: %v", err)
	}
	if status != "succeeded" || modelID != "anthropic/claude-haiku-4-5" {
		t.Fatalf("run = (%s, %s), want succeeded on haiku", status, modelID)
	}
	// Seeded platform price: haiku $1/MTok in, $5/MTok out → 2 MTok + 1 MTok = $7.
	if cost != 7.0 {
		t.Fatalf("cost = %v, want 7.0", cost)
	}
	if inputTokens != 2_000_000 || outputTokens != 1_000_000 {
		t.Fatalf("tokens = (%d, %d)", inputTokens, outputTokens)
	}
	if provider.lastReq.Prompt != "Extract the total." {
		t.Fatalf("prompt = %q", provider.lastReq.Prompt)
	}
}

func TestRunnerFallbackChain(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	runID := seedRun(t, pool, ws, `{"model":"anthropic/claude-haiku-4-5"}`, `{"models":["openai/gpt-4.1"]}`)
	broken := &fakeProvider{id: "anthropic", err: fmt.Errorf("provider down")}
	working := &fakeProvider{id: "openai", result: ExtractResult{OutputJSON: json.RawMessage(`{"total": 1}`)}}

	if err := newTestRunner(pool, broken, working).Execute(ctx, runID, false); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}

	if broken.calls != 1 || working.calls != 1 {
		t.Fatalf("calls = (%d, %d), want fallback after primary failure", broken.calls, working.calls)
	}
	var status, modelID string
	var attempts []Attempt
	var attemptsJSON []byte
	if err := pool.QueryRow(ctx, `SELECT status, model_id, attempts_json FROM ocr_runs WHERE id=$1`, runID).Scan(&status, &modelID, &attemptsJSON); err != nil {
		t.Fatalf("read run: %v", err)
	}
	if err := json.Unmarshal(attemptsJSON, &attempts); err != nil {
		t.Fatalf("attempts json: %v", err)
	}
	if status != "succeeded" || modelID != "openai/gpt-4.1" {
		t.Fatalf("run = (%s, %s), want succeeded on fallback", status, modelID)
	}
	if len(attempts) != 2 || attempts[0].Error == "" || attempts[1].Error != "" {
		t.Fatalf("attempts = %+v, want failed primary then clean fallback", attempts)
	}
}

func TestRunnerAllProvidersFail(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	t.Run("retryable failure requeues", func(t *testing.T) {
		runID := seedRun(t, pool, ws, `{"model":"anthropic/claude-haiku-4-5"}`, `{}`)
		broken := &fakeProvider{id: "anthropic", err: fmt.Errorf("boom")}
		if err := newTestRunner(pool, broken).Execute(ctx, runID, false); err == nil {
			t.Fatal("Execute() error = nil, want failure")
		}
		var status string
		if err := pool.QueryRow(ctx, `SELECT status FROM ocr_runs WHERE id=$1`, runID).Scan(&status); err != nil {
			t.Fatalf("read run: %v", err)
		}
		if status != "queued" {
			t.Fatalf("status = %q, want queued for retry", status)
		}
	})

	t.Run("final attempt dead-letters", func(t *testing.T) {
		runID := seedRun(t, pool, ws, `{"model":"anthropic/claude-haiku-4-5"}`, `{}`)
		broken := &fakeProvider{id: "anthropic", err: fmt.Errorf("boom")}
		if err := newTestRunner(pool, broken).Execute(ctx, runID, true); err == nil {
			t.Fatal("Execute() error = nil, want failure")
		}
		var status string
		var message *string
		if err := pool.QueryRow(ctx, `SELECT status, error_message FROM ocr_runs WHERE id=$1`, runID).Scan(&status, &message); err != nil {
			t.Fatalf("read run: %v", err)
		}
		if status != "dead_lettered" || message == nil {
			t.Fatalf("run = (%s, %v), want dead_lettered with message", status, message)
		}
	})
}

func TestRunnerSettledRunIsIdempotent(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	runID := seedRun(t, pool, ws, `{"model":"anthropic/claude-haiku-4-5"}`, `{}`)
	if _, err := pool.Exec(ctx, `UPDATE ocr_runs SET status='succeeded' WHERE id=$1`, runID); err != nil {
		t.Fatalf("settle run: %v", err)
	}
	provider := &fakeProvider{id: "anthropic", result: ExtractResult{OutputJSON: json.RawMessage(`{}`)}}
	if err := newTestRunner(pool, provider).Execute(ctx, runID, false); err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if provider.calls != 0 {
		t.Fatalf("provider called %d times on settled run, want 0", provider.calls)
	}
}
