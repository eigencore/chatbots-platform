// Package llmtrace persists one llm_calls row per provider call — the first
// piece of the in-house LLM tracing decided in architecture.md §7, and the
// FinOps usage ledger of §8 (tokens + computed USD cost, synchronously).
package llmtrace

import (
	"context"
	"errors"
	"log/slog"
	"math"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Call struct {
	WorkspaceID    string
	ConversationID *string
	AgentID        *string
	Provider       string
	Model          string // "<provider>/<model>"
	Latency        time.Duration
	InputTokens    int
	OutputTokens   int
	Error          error
}

type Recorder struct {
	pool *pgxpool.Pool
}

func NewRecorder(pool *pgxpool.Pool) Recorder {
	return Recorder{pool: pool}
}

// Record inserts the call and returns the computed cost (nil when no
// model_prices row exists — never a guess).
func (r Recorder) Record(ctx context.Context, call Call) (*float64, error) {
	cost, err := r.CostUSD(ctx, call.WorkspaceID, call.Model, call.InputTokens, call.OutputTokens)
	if err != nil {
		return nil, err
	}
	callID, err := id.New("llmcall")
	if err != nil {
		return nil, err
	}
	var errorMessage *string
	if call.Error != nil {
		message := call.Error.Error()
		errorMessage = &message
	}
	_, err = r.pool.Exec(ctx, `
		INSERT INTO llm_calls (id, workspace_id, conversation_id, agent_id, provider, model,
			latency_ms, input_tokens, output_tokens, cost_usd, error)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
	`, callID, call.WorkspaceID, call.ConversationID, call.AgentID, call.Provider, call.Model,
		call.Latency.Milliseconds(), call.InputTokens, call.OutputTokens, cost, errorMessage)
	return cost, err
}

// RecordOrLog records and logs instead of failing the caller: tracing must
// never break the conversation it describes.
func (r Recorder) RecordOrLog(ctx context.Context, call Call) *float64 {
	cost, err := r.Record(ctx, call)
	if err != nil {
		slog.Error("failed to record llm call", "error", err, "model", call.Model, "workspaceId", call.WorkspaceID)
	}
	return cost
}

// CostUSD prices tokens against model_prices: the workspace override wins
// over the platform default; no row means unknown cost (nil), never a guess.
func (r Recorder) CostUSD(ctx context.Context, workspaceID, modelID string, inputTokens, outputTokens int) (*float64, error) {
	var inputPrice, outputPrice float64
	err := r.pool.QueryRow(ctx, `
		SELECT input_usd_per_mtok, output_usd_per_mtok FROM model_prices
		WHERE model_id = $1 AND (workspace_id = $2 OR visibility = 'platform')
		ORDER BY (workspace_id = $2) DESC NULLS LAST
		LIMIT 1
	`, modelID, workspaceID).Scan(&inputPrice, &outputPrice)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	cost := (float64(inputTokens)*inputPrice + float64(outputTokens)*outputPrice) / 1_000_000
	cost = math.Round(cost*1e6) / 1e6
	return &cost, nil
}
