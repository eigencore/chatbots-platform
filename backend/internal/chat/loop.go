package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"sync"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/agents"
	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/llmtrace"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
)

// Emitter receives stream events (api-contracts.md § SSE stream). Handlers
// adapt it to SSE; tests capture events directly.
type Emitter func(event string, payload any)

// Loop runs the agent conversation loop: LLM step → tool execution → repeat,
// up to the agent version's maxSteps. Golden rule honored throughout: every
// DB access is a per-statement pool call, never held across provider calls.
type Loop struct {
	repo      Repository
	agents    agents.Repository
	providers llmruntime.ProviderSet
	executor  toolexec.Executor
	trace     llmtrace.Recorder
	logger    *slog.Logger
	cfg       LoopConfig
}

// LoopConfig tunes the loop's robustness knobs; zero values fall back to the
// documented defaults (.env.example).
type LoopConfig struct {
	// ProviderMaxAttempts caps total provider.Chat attempts per step (first
	// call + transient-error retries). Env: CHAT_PROVIDER_MAX_RETRIES.
	ProviderMaxAttempts int
	// ToolConcurrency bounds how many of a step's tool calls run in
	// parallel. Env: CHAT_TOOL_CONCURRENCY.
	ToolConcurrency int
	// HistoryTokenBudget caps the estimated tokens of the history sent to
	// the provider (persistence is never pruned). Env:
	// CHAT_HISTORY_TOKEN_BUDGET.
	HistoryTokenBudget int
	// RetryBaseDelay seeds the exponential backoff between provider
	// attempts. Internal knob (no env); tests shrink it.
	RetryBaseDelay time.Duration
}

const (
	defaultMaxSteps            = 10
	defaultProviderMaxAttempts = 3
	defaultToolConcurrency     = 4
	defaultRetryBaseDelay      = 500 * time.Millisecond
)

func NewLoop(repo Repository, agentsRepo agents.Repository, providers llmruntime.ProviderSet,
	executor toolexec.Executor, trace llmtrace.Recorder, logger *slog.Logger, cfg LoopConfig) Loop {
	if cfg.ProviderMaxAttempts < 1 {
		cfg.ProviderMaxAttempts = defaultProviderMaxAttempts
	}
	if cfg.ToolConcurrency < 1 {
		cfg.ToolConcurrency = defaultToolConcurrency
	}
	if cfg.HistoryTokenBudget < 1 {
		cfg.HistoryTokenBudget = defaultTokenBudget
	}
	if cfg.RetryBaseDelay <= 0 {
		cfg.RetryBaseDelay = defaultRetryBaseDelay
	}
	return Loop{repo: repo, agents: agentsRepo, providers: providers, executor: executor,
		trace: trace, logger: logger, cfg: cfg}
}

// Run executes the loop for a conversation whose newest message is the
// just-persisted user message. Returns an error only for terminal failures
// (the caller emits it as an `error` event).
func (l Loop) Run(ctx context.Context, conversation Conversation, emit Emitter) error {
	agent, err := l.agents.Get(ctx, conversation.WorkspaceID, conversation.AgentID)
	if err != nil {
		return fmt.Errorf("load agent: %w", err)
	}
	version := agent.LatestVersion
	if version.ModelID == "" {
		return fmt.Errorf("agent %q has no model configured", agent.Slug)
	}
	provider, err := l.providers.For(version.ModelID)
	if err != nil {
		return err
	}

	system := ""
	if version.PromptRef != "" {
		system, err = l.repo.PromptTemplate(ctx, conversation.WorkspaceID, version.PromptRef, version.PromptVersion)
		if err != nil {
			return fmt.Errorf("resolve prompt %q: %w", version.PromptRef, err)
		}
	}

	toolSpecs, err := l.repo.AgentTools(ctx, version.ID)
	if err != nil {
		return fmt.Errorf("load agent tools: %w", err)
	}
	toolDefs := make([]llmruntime.ToolDef, 0, len(toolSpecs))
	specBySlug := make(map[string]AgentToolSpec, len(toolSpecs))
	for _, spec := range toolSpecs {
		toolDefs = append(toolDefs, llmruntime.ToolDef{
			Name:        spec.Slug,
			Description: spec.Description,
			InputSchema: spec.InputSchemaJSON,
		})
		specBySlug[spec.Slug] = spec
	}

	history, err := l.repo.History(ctx, conversation.WorkspaceID, conversation.ID)
	if err != nil {
		return err
	}

	maxSteps := version.MaxSteps
	if maxSteps <= 0 {
		maxSteps = defaultMaxSteps
	}

	for step := 0; step < maxSteps; step++ {
		messageID, err := id.New("msg")
		if err != nil {
			return err
		}
		emit("message_start", map[string]any{"id": messageID, "role": "assistant", "model": version.ModelID})

		request := llmruntime.ChatRequest{
			ModelID: version.ModelID,
			System:  system,
			// Budget-pruned view of the history; the DB keeps it complete.
			Messages:    pruneHistory(history, l.cfg.HistoryTokenBudget),
			Tools:       toolDefs,
			Temperature: version.Temperature,
		}

		// No DB connection is held here: the repository uses per-statement
		// pool calls, so the provider stream owns the wall-clock alone.
		result, costUSD, chatErr := l.chatStep(ctx, conversation, provider, version.ModelID, request,
			func(event llmruntime.StreamEvent) {
				switch event.Type {
				case "text_delta":
					emit("text_delta", map[string]any{"delta": event.Delta})
				case "tool_use_start":
					emit("tool_use_start", map[string]any{"id": event.ToolUseID, "name": event.ToolName})
				}
			})
		if chatErr != nil {
			return fmt.Errorf("%s: %w", provider.ID(), chatErr)
		}
		emit("usage", map[string]any{
			"model":        version.ModelID,
			"inputTokens":  result.InputTokens,
			"outputTokens": result.OutputTokens,
			"costUsd":      costUSD,
		})

		stopReason := result.StopReason
		if _, err := l.repo.AppendMessage(ctx, conversation.ID, messageID, "assistant",
			result.Parts, &version.ModelID, &stopReason, &result.InputTokens, &result.OutputTokens); err != nil {
			return fmt.Errorf("persist assistant message: %w", err)
		}
		emit("message_end", map[string]any{"id": messageID, "stopReason": stopReason})
		history = append(history, llmruntime.Message{Role: "assistant", Parts: result.Parts})

		toolUses := toolUseParts(result.Parts)
		if len(toolUses) == 0 {
			return nil
		}

		resultParts := l.executeTools(ctx, conversation, specBySlug, toolUses, emit)
		if _, err := l.repo.AppendMessage(ctx, conversation.ID, "", "tool", resultParts, nil, nil, nil, nil); err != nil {
			return fmt.Errorf("persist tool message: %w", err)
		}
		history = append(history, llmruntime.Message{Role: "tool", Parts: resultParts})
	}
	return fmt.Errorf("conversation stopped after %d steps without a final response", maxSteps)
}

// chatStep calls the provider with bounded retries on transient errors
// (429/5xx/network per llmruntime.IsRetryable), tracing every attempt in
// llm_calls. Retrying is only safe while nothing has been emitted to the
// client: once a text_delta or tool_use_start reached the SSE stream, a
// retry would duplicate content, so the step fails exactly like before.
// Retry-After from the provider is honored; the total budget stays bounded
// by the stream context (CHAT_STREAM_TIMEOUT_MS).
func (l Loop) chatStep(ctx context.Context, conversation Conversation, provider llmruntime.Provider,
	modelID string, request llmruntime.ChatRequest,
	onEvent func(llmruntime.StreamEvent)) (llmruntime.ChatResult, *float64, error) {

	streamStarted := false
	wrapped := func(event llmruntime.StreamEvent) {
		streamStarted = true
		onEvent(event)
	}

	for attempt := 1; ; attempt++ {
		started := time.Now()
		result, chatErr := provider.Chat(ctx, request, wrapped)
		costUSD := l.trace.RecordOrLog(ctx, llmtrace.Call{
			WorkspaceID:    conversation.WorkspaceID,
			ConversationID: &conversation.ID,
			AgentID:        &conversation.AgentID,
			Provider:       provider.ID(),
			Model:          modelID,
			Latency:        time.Since(started),
			InputTokens:    result.InputTokens,
			OutputTokens:   result.OutputTokens,
			Error:          chatErr,
		})
		if chatErr == nil {
			return result, costUSD, nil
		}
		if streamStarted || attempt >= l.cfg.ProviderMaxAttempts ||
			!llmruntime.IsRetryable(chatErr) || ctx.Err() != nil {
			return result, costUSD, chatErr
		}

		delay := retryDelay(attempt, l.cfg.RetryBaseDelay, chatErr)
		l.logger.Warn("provider call failed; retrying",
			"provider", provider.ID(), "conversationId", conversation.ID,
			"attempt", attempt, "maxAttempts", l.cfg.ProviderMaxAttempts,
			"delay", delay, "error", chatErr)
		select {
		case <-ctx.Done():
			return llmruntime.ChatResult{}, nil, chatErr
		case <-time.After(delay):
		}
	}
}

// retryDelay is exponential backoff with jitter (+0..50%); a provider
// Retry-After wins when it asks for a longer wait.
func retryDelay(attempt int, base time.Duration, err error) time.Duration {
	delay := base << (attempt - 1)
	delay += time.Duration(rand.Int64N(int64(delay)/2 + 1))
	if after := llmruntime.RetryAfterOf(err); after > delay {
		delay = after
	}
	return delay
}

func toolUseParts(parts []llmruntime.Part) []llmruntime.Part {
	uses := make([]llmruntime.Part, 0)
	for _, part := range parts {
		if part.Type == "tool_use" {
			uses = append(uses, part)
		}
	}
	return uses
}

// executeTools runs a step's tool calls in parallel with bounded concurrency
// (CHAT_TOOL_CONCURRENCY). tool_result events are emitted as each call
// finishes — emission order may vary — but the returned (and therefore
// persisted) parts keep the tool_use order, so the history replayed to the
// provider is deterministic. One tool failing never aborts the others: it
// becomes an isError tool_result like before. Emitters must be safe for
// concurrent use (the SSE stream serializes sends with a mutex).
func (l Loop) executeTools(ctx context.Context, conversation Conversation,
	specs map[string]AgentToolSpec, uses []llmruntime.Part, emit Emitter) []llmruntime.Part {

	results := make([]llmruntime.Part, len(uses))
	semaphore := make(chan struct{}, l.cfg.ToolConcurrency)
	var wg sync.WaitGroup
	for i, use := range uses {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// Fail fast when the stream context is already gone instead of
			// queueing behind the semaphore: the call becomes an isError
			// tool_result, same isolated-failure pattern as any tool error.
			select {
			case semaphore <- struct{}{}:
			case <-ctx.Done():
				part := llmruntime.Part{Type: "tool_result", ToolUseID: use.ID, Name: use.Name,
					IsError: true, Content: errorContent("tool call canceled: " + ctx.Err().Error())}
				emit("tool_result", map[string]any{
					"toolUseId": part.ToolUseID,
					"name":      use.Name,
					"input":     json.RawMessage(use.Input),
					"content":   json.RawMessage(part.Content),
					"isError":   true,
				})
				results[i] = part
				return
			}
			defer func() { <-semaphore }()

			part := l.executeTool(ctx, conversation, specs, use)
			emit("tool_result", map[string]any{
				"toolUseId": part.ToolUseID,
				"name":      use.Name,
				"input":     json.RawMessage(use.Input),
				"content":   json.RawMessage(part.Content),
				"isError":   part.IsError,
			})
			results[i] = part
		}()
	}
	wg.Wait()
	return results
}

// executeTool runs one tool call through toolexec (audited in tool_runs) and
// always returns a tool_result part — errors become isError results the
// model can react to instead of terminal failures.
func (l Loop) executeTool(ctx context.Context, conversation Conversation,
	specs map[string]AgentToolSpec, use llmruntime.Part) llmruntime.Part {

	part := llmruntime.Part{Type: "tool_result", ToolUseID: use.ID, Name: use.Name}

	spec, ok := specs[use.Name]
	if !ok {
		part.IsError = true
		part.Content = errorContent(fmt.Sprintf("tool %q is not available to this agent", use.Name))
		return part
	}

	args := map[string]any{}
	if len(use.Input) > 0 {
		if err := json.Unmarshal(use.Input, &args); err != nil {
			part.IsError = true
			part.Content = errorContent("invalid tool arguments: " + err.Error())
			return part
		}
	}
	// Reserved scope argument, ALWAYS overwritten — even when nil/empty — so
	// a model-supplied value can never reach a tool. When the spec carries no
	// KB attachments, kb.search fails with "no knowledge bases are attached",
	// which is the correct outcome (it must not search model-chosen KBs).
	args[nativetools.AllowedKnowledgeBaseIDsArg] = spec.KnowledgeBaseIDs

	consumerType := "agent"
	execution, err := l.executor.Execute(ctx, toolexec.ExecuteRequest{
		WorkspaceID: conversation.WorkspaceID,
		Version: toolexec.VersionSpec{
			ID:                   spec.VersionID,
			ToolSlug:             spec.Slug,
			InvocationType:       spec.InvocationType,
			InvocationConfigJSON: spec.InvocationJSON,
			TimeoutMs:            spec.TimeoutMs,
		},
		Args:           args,
		ConsumerType:   &consumerType,
		ConsumerID:     &conversation.AgentID,
		ConversationID: &conversation.ID,
	})
	if err != nil {
		l.logger.Warn("tool execution failed", "tool", use.Name, "conversationId", conversation.ID, "error", err)
		part.IsError = true
		part.Content = errorContent(err.Error())
		return part
	}

	encoded, err := json.Marshal(execution.Result)
	if err != nil {
		part.IsError = true
		part.Content = errorContent("tool result is not serializable: " + err.Error())
		return part
	}
	part.Content = encoded
	return part
}

func errorContent(message string) json.RawMessage {
	encoded, err := json.Marshal(map[string]string{"error": message})
	if err != nil {
		return json.RawMessage(`{"error":"tool execution failed"}`)
	}
	return encoded
}
