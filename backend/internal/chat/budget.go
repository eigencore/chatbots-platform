package chat

import (
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
)

// History pruning: the request sent to the provider is trimmed to a token
// budget (CHAT_HISTORY_TOKEN_BUDGET); persistence in conversation_messages
// never changes — the full history stays in the DB.
//
// Estimator: ~4 characters per token over the parts' payloads plus a small
// per-message overhead. Deliberately simple — see DECISIONS-PENDING
// ("history budget: char/4 estimator, no auto-summary").

const (
	// truncationNotice is prepended (NOT persisted) when pruning happened, so
	// the model knows context is incomplete.
	truncationNotice = "[earlier messages truncated]"

	charsPerToken      = 4
	perMessageOverhead = 4 // role/framing tokens
	defaultTokenBudget = 100_000
)

// pruneHistory drops the oldest messages until the estimate fits the budget.
// Invariants:
//   - an assistant message carrying tool_use parts and the tool message(s)
//     that follow it are one group: kept or dropped whole (providers reject
//     tool_result without its tool_use);
//   - the newest group always survives, even over budget — something must be
//     sent;
//   - when anything was dropped, a synthetic user notice is prepended.
func pruneHistory(history []llmruntime.Message, budgetTokens int) []llmruntime.Message {
	if budgetTokens <= 0 || len(history) == 0 {
		return history
	}
	total := 0
	for i := range history {
		total += estimateMessageTokens(history[i])
	}
	if total <= budgetTokens {
		return history
	}

	groups := groupHistory(history)
	dropFrom := 0 // groups[:dropFrom] are dropped
	for dropFrom < len(groups)-1 && total > budgetTokens {
		for _, message := range groups[dropFrom] {
			total -= estimateMessageTokens(message)
		}
		dropFrom++
	}
	if dropFrom == 0 {
		// Nothing droppable (a single over-budget group): send it as-is,
		// without a misleading truncation notice.
		return history
	}

	pruned := make([]llmruntime.Message, 0, len(history))
	pruned = append(pruned, llmruntime.Message{
		Role:  "user",
		Parts: []llmruntime.Part{{Type: "text", Text: truncationNotice}},
	})
	for _, group := range groups[dropFrom:] {
		pruned = append(pruned, group...)
	}
	return pruned
}

// groupHistory splits messages into prune-atomic groups: an assistant
// message with tool_use parts absorbs the tool message(s) that follow it;
// everything else is a group of one. A stray tool message (should not
// happen) sticks to the previous group rather than becoming droppable alone.
func groupHistory(history []llmruntime.Message) [][]llmruntime.Message {
	groups := make([][]llmruntime.Message, 0, len(history))
	for i := 0; i < len(history); i++ {
		message := history[i]
		if message.Role == "tool" && len(groups) > 0 {
			last := len(groups) - 1
			groups[last] = append(groups[last], message)
			continue
		}
		group := []llmruntime.Message{message}
		if message.Role == "assistant" && hasToolUse(message) {
			for i+1 < len(history) && history[i+1].Role == "tool" {
				i++
				group = append(group, history[i])
			}
		}
		groups = append(groups, group)
	}
	return groups
}

func hasToolUse(message llmruntime.Message) bool {
	for _, part := range message.Parts {
		if part.Type == "tool_use" {
			return true
		}
	}
	return false
}

func estimateMessageTokens(message llmruntime.Message) int {
	chars := 0
	for _, part := range message.Parts {
		chars += len(part.Text) + len(part.Content) + len(part.Input)
	}
	return chars/charsPerToken + perMessageOverhead
}
