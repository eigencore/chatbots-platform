package ocrexec

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/aleon/chatbots-platform/backend/internal/safehttp"
)

// Runner executes one OCR run end to end: load state, fetch the document,
// walk the provider fallback chain, persist output + metrics + USD cost.
//
// Golden rule (architecture.md §4.3): no DB connection is held across an LLM
// or download call — every query is a standalone pool statement.
type Runner struct {
	pool      *pgxpool.Pool
	providers ProviderSet
	// fetch downloads the source document. Swappable for tests.
	fetch func(ctx context.Context, sourceURI string) (mediaType string, b64 string, err error)
}

func NewRunner(pool *pgxpool.Pool, providers ProviderSet) *Runner {
	return &Runner{pool: pool, providers: providers, fetch: fetchHTTPImage}
}

type runState struct {
	WorkspaceID    string
	SourceType     string
	SourceURI      string
	Status         string
	PromptTemplate string
	OutputSchema   json.RawMessage
	ProviderConfig json.RawMessage
	FallbackPolicy json.RawMessage
	BindingMinConf *float64
	BindingLowConf *string
}

// Attempt is one provider try, persisted in ocr_runs.attempts_json.
type Attempt struct {
	ModelID   string `json:"modelId"`
	LatencyMs int    `json:"latencyMs"`
	Error     string `json:"error,omitempty"`
}

type providerConfig struct {
	Model string `json:"model"`
}

type fallbackPolicy struct {
	Models []string `json:"models"`
}

// Execute processes the run. finalAttempt tells the runner whether a failure
// should dead-letter the run (no more queue retries) or return it to queued.
func (r *Runner) Execute(ctx context.Context, runID string, finalAttempt bool) error {
	state, err := r.loadState(ctx, runID)
	if err != nil {
		return err
	}
	if state.Status == "succeeded" || state.Status == "needs_review" || state.Status == "dead_lettered" {
		return nil // idempotent re-delivery of a settled run
	}

	if _, err := r.pool.Exec(ctx, `UPDATE ocr_runs SET status='running' WHERE id=$1`, runID); err != nil {
		return err
	}

	execErr := r.execute(ctx, runID, state)
	if execErr == nil {
		return nil
	}

	nextStatus := "queued"
	if finalAttempt {
		nextStatus = "dead_lettered"
	}
	message := execErr.Error()
	if _, err := r.pool.Exec(ctx, `
		UPDATE ocr_runs SET status=$2, error_message=$3,
			completed_at = CASE WHEN $2='dead_lettered' THEN NOW() ELSE NULL END
		WHERE id=$1
	`, runID, nextStatus, message); err != nil {
		return errors.Join(execErr, err)
	}
	return execErr
}

func (r *Runner) execute(ctx context.Context, runID string, state runState) error {
	chain, err := modelChain(state)
	if err != nil {
		return err
	}

	if state.SourceType != "url" {
		return fmt.Errorf("source type %q is not supported yet (only url)", state.SourceType)
	}
	mediaType, imageB64, err := r.fetch(ctx, state.SourceURI)
	if err != nil {
		return fmt.Errorf("fetch source document: %w", err)
	}

	prompt := state.PromptTemplate
	if strings.TrimSpace(prompt) == "" {
		prompt = "Extract the fields defined by the tool schema from this document. Use null for fields that are not present."
	}

	attempts := make([]Attempt, 0, len(chain))
	for _, modelID := range chain {
		provider, _, err := r.providers.For(modelID)
		if err != nil {
			attempts = append(attempts, Attempt{ModelID: modelID, Error: err.Error()})
			continue
		}

		attemptCtx, cancel := context.WithTimeout(ctx, 120*time.Second)
		started := time.Now()
		result, err := provider.Extract(attemptCtx, ExtractRequest{
			ModelID:        modelID,
			Prompt:         prompt,
			Schema:         state.OutputSchema,
			ImageMediaType: mediaType,
			ImageBase64:    imageB64,
		})
		cancel()
		latency := int(time.Since(started).Milliseconds())

		if err != nil {
			attempts = append(attempts, Attempt{ModelID: modelID, LatencyMs: latency, Error: err.Error()})
			continue
		}
		attempts = append(attempts, Attempt{ModelID: modelID, LatencyMs: latency})
		return r.persistSuccess(ctx, runID, state, modelID, result, attempts)
	}

	if err := r.persistAttempts(ctx, runID, attempts); err != nil {
		return err
	}
	return fmt.Errorf("all %d providers failed (last: %s)", len(chain), lastError(attempts))
}

func (r *Runner) loadState(ctx context.Context, runID string) (runState, error) {
	var state runState
	err := r.pool.QueryRow(ctx, `
		SELECT run.workspace_id, run.source_type, run.source_uri, run.status,
			v.prompt_template, v.output_schema_json, v.provider_config_json, v.fallback_policy_json,
			b.min_confidence, b.low_confidence_action
		FROM ocr_runs run
		JOIN ocr_extractor_versions v ON v.id = run.extractor_version_id
		LEFT JOIN ocr_bindings b ON b.id = run.binding_id
		WHERE run.id = $1
	`, runID).Scan(
		&state.WorkspaceID, &state.SourceType, &state.SourceURI, &state.Status,
		&state.PromptTemplate, &state.OutputSchema, &state.ProviderConfig, &state.FallbackPolicy,
		&state.BindingMinConf, &state.BindingLowConf,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return runState{}, fmt.Errorf("ocr run %q not found", runID)
	}
	return state, err
}

func (r *Runner) persistSuccess(ctx context.Context, runID string, state runState, modelID string, result ExtractResult, attempts []Attempt) error {
	cost, err := r.costUSD(ctx, state.WorkspaceID, modelID, result.InputTokens, result.OutputTokens)
	if err != nil {
		return err
	}

	confidence := extractConfidence(result.OutputJSON)
	status := "succeeded"
	// Confidence gating (ocr-redesign.md §2.4): below the binding threshold
	// the run is flagged instead of silently trusted.
	if confidence != nil && state.BindingMinConf != nil && *confidence < *state.BindingMinConf {
		status = "needs_review"
	}

	attemptsJSON, err := json.Marshal(attempts)
	if err != nil {
		return err
	}
	totalLatency := 0
	for _, a := range attempts {
		totalLatency += a.LatencyMs
	}

	_, err = r.pool.Exec(ctx, `
		UPDATE ocr_runs SET status=$2, output_json=$3, model_id=$4, confidence=$5,
			input_tokens=$6, output_tokens=$7, cost_usd=$8, latency_ms=$9,
			attempts_json=$10, error_message=NULL, completed_at=NOW()
		WHERE id=$1
	`, runID, status, result.OutputJSON, modelID, confidence,
		result.InputTokens, result.OutputTokens, cost, totalLatency, attemptsJSON)
	return err
}

func (r *Runner) persistAttempts(ctx context.Context, runID string, attempts []Attempt) error {
	attemptsJSON, err := json.Marshal(attempts)
	if err != nil {
		return err
	}
	_, err = r.pool.Exec(ctx, `UPDATE ocr_runs SET attempts_json=$2 WHERE id=$1`, runID, attemptsJSON)
	return err
}

// costUSD prices tokens against model_prices: the workspace override wins
// over the platform default; no row means unknown cost (NULL), never a guess.
func (r *Runner) costUSD(ctx context.Context, workspaceID, modelID string, inputTokens, outputTokens int) (*float64, error) {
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
	return &cost, nil
}

func modelChain(state runState) ([]string, error) {
	var primary providerConfig
	_ = json.Unmarshal(state.ProviderConfig, &primary)
	var fallback fallbackPolicy
	_ = json.Unmarshal(state.FallbackPolicy, &fallback)

	chain := make([]string, 0, 1+len(fallback.Models))
	seen := map[string]bool{}
	for _, modelID := range append([]string{primary.Model}, fallback.Models...) {
		if modelID == "" || seen[modelID] {
			continue
		}
		seen[modelID] = true
		chain = append(chain, modelID)
	}
	if len(chain) == 0 {
		return nil, fmt.Errorf("extractor version has no model configured (provider_config_json.model)")
	}
	return chain, nil
}

// extractConfidence reads an optional self-reported `_confidence` field from
// the model output. Absent means no gating.
func extractConfidence(output json.RawMessage) *float64 {
	var fields map[string]any
	if err := json.Unmarshal(output, &fields); err != nil {
		return nil
	}
	value, ok := fields["_confidence"].(float64)
	if !ok || value < 0 || value > 1 {
		return nil
	}
	return &value
}

func lastError(attempts []Attempt) string {
	for i := len(attempts) - 1; i >= 0; i-- {
		if attempts[i].Error != "" {
			return attempts[i].Error
		}
	}
	return "unknown error"
}

const maxImageBytes = 20 << 20 // 20 MiB

func fetchHTTPImage(ctx context.Context, sourceURI string) (string, string, error) {
	if !strings.HasPrefix(sourceURI, "http://") && !strings.HasPrefix(sourceURI, "https://") {
		return "", "", fmt.Errorf("source uri must be http(s), got %q", sourceURI)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURI, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("User-Agent", "chatbots-platform-ocr/1.0")
	resp, err := safehttp.ExternalClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", "", fmt.Errorf("document fetch returned %d", resp.StatusCode)
	}
	payload, err := io.ReadAll(io.LimitReader(resp.Body, maxImageBytes+1))
	if err != nil {
		return "", "", err
	}
	if len(payload) > maxImageBytes {
		return "", "", fmt.Errorf("document exceeds %d bytes", maxImageBytes)
	}
	mediaType := resp.Header.Get("Content-Type")
	if mediaType == "" || strings.HasPrefix(mediaType, "application/octet-stream") {
		mediaType = http.DetectContentType(payload)
	}
	if idx := strings.Index(mediaType, ";"); idx > 0 {
		mediaType = mediaType[:idx]
	}
	return mediaType, base64.StdEncoding.EncodeToString(payload), nil
}
