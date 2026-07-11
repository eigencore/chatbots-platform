package toolexec

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Run is the audit record of one tool execution (docs/tools-redesign.md §7.1).
// Args and result are stored scrubbed: any secret value resolved during the
// execution is replaced before persistence.
type Run struct {
	ID             string          `json:"id"`
	WorkspaceID    string          `json:"workspaceId"`
	ToolVersionID  string          `json:"toolVersionId"`
	BindingID      *string         `json:"bindingId"`
	ConsumerType   *string         `json:"consumerType"`
	ConsumerID     *string         `json:"consumerId"`
	ConversationID *string         `json:"conversationId"`
	OperationID    *string         `json:"operationId"`
	Status         string          `json:"status"`
	ArgsJSON       json.RawMessage `json:"argsJson"`
	ResultJSON     json.RawMessage `json:"resultJson"`
	ErrorMessage   *string         `json:"errorMessage"`
	LatencyMs      *int            `json:"latencyMs"`
	CostUSD        *float64        `json:"costUsd"`
}

type RunRecorder struct {
	pool *pgxpool.Pool
}

func NewRunRecorder(pool *pgxpool.Pool) RunRecorder {
	return RunRecorder{pool: pool}
}

// Record inserts the run. A duplicate operation ID is a no-op (idempotent
// re-delivery), reported via the inserted return value.
func (r RunRecorder) Record(ctx context.Context, run Run) (Run, bool, error) {
	if run.ID == "" {
		runID, err := id.New("toolrun")
		if err != nil {
			return Run{}, false, err
		}
		run.ID = runID
	}
	run.ArgsJSON = defaultRawJSON(run.ArgsJSON)
	run.ResultJSON = defaultRawJSON(run.ResultJSON)

	tag, err := r.pool.Exec(ctx, `
		INSERT INTO tool_runs (
			id, workspace_id, tool_version_id, binding_id, consumer_type, consumer_id,
			conversation_id, operation_id, status, args_json, result_json, error_message,
			latency_ms, cost_usd
		)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
		ON CONFLICT (operation_id) WHERE operation_id IS NOT NULL DO NOTHING
	`, run.ID, run.WorkspaceID, run.ToolVersionID, run.BindingID, run.ConsumerType, run.ConsumerID,
		run.ConversationID, run.OperationID, run.Status, run.ArgsJSON, run.ResultJSON, run.ErrorMessage,
		run.LatencyMs, run.CostUSD)
	if err != nil {
		return Run{}, false, err
	}
	return run, tag.RowsAffected() == 1, nil
}

// Scrub replaces every resolved secret value inside payload with a mask so
// secrets never reach the database or logs.
func Scrub(payload json.RawMessage, secretValues []string) json.RawMessage {
	if len(payload) == 0 || len(secretValues) == 0 {
		return payload
	}
	scrubbed := string(payload)
	for _, value := range secretValues {
		if value == "" {
			continue
		}
		encoded, err := json.Marshal(value)
		if err != nil {
			continue
		}
		// Replace both the raw value and its JSON-escaped form.
		scrubbed = strings.ReplaceAll(scrubbed, strings.Trim(string(encoded), `"`), "***")
		scrubbed = strings.ReplaceAll(scrubbed, value, "***")
	}
	return json.RawMessage(scrubbed)
}
