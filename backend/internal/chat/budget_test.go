package chat

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

func textMessage(role, text string) llmruntime.Message {
	return llmruntime.Message{Role: role, Parts: []llmruntime.Part{{Type: "text", Text: text}}}
}

func toolUseGroup(id string, payload int) (llmruntime.Message, llmruntime.Message) {
	use := llmruntime.Message{Role: "assistant", Parts: []llmruntime.Part{
		{Type: "tool_use", ID: id, Name: "adder", Input: json.RawMessage(`{"a":1,"b":2}`)},
	}}
	result := llmruntime.Message{Role: "tool", Parts: []llmruntime.Part{
		{Type: "tool_result", ToolUseID: id, Content: json.RawMessage(`"` + strings.Repeat("r", payload) + `"`)},
	}}
	return use, result
}

func rolesOf(history []llmruntime.Message) []string {
	roles := make([]string, 0, len(history))
	for _, message := range history {
		roles = append(roles, message.Role)
	}
	return roles
}

func hasOrphanToolResult(history []llmruntime.Message) bool {
	seenUses := map[string]bool{}
	for _, message := range history {
		for _, part := range message.Parts {
			switch part.Type {
			case "tool_use":
				seenUses[part.ID] = true
			case "tool_result":
				if !seenUses[part.ToolUseID] {
					return true
				}
			}
		}
	}
	return false
}

func TestPruneHistory(t *testing.T) {
	t.Run("under budget is untouched", func(t *testing.T) {
		history := []llmruntime.Message{
			textMessage("user", "hello"),
			textMessage("assistant", "hi"),
		}
		pruned := pruneHistory(history, 1000)
		if len(pruned) != 2 {
			t.Fatalf("pruned = %v, want unchanged", rolesOf(pruned))
		}
		if pruned[0].Parts[0].Text == truncationNotice {
			t.Fatal("no notice expected when nothing was pruned")
		}
	})

	t.Run("drops oldest first and prepends the notice", func(t *testing.T) {
		history := []llmruntime.Message{
			textMessage("user", strings.Repeat("a", 400)), // ~104 tokens
			textMessage("assistant", strings.Repeat("b", 400)),
			textMessage("user", strings.Repeat("c", 400)),
		}
		pruned := pruneHistory(history, 250)
		if pruned[0].Role != "user" || pruned[0].Parts[0].Text != truncationNotice {
			t.Fatalf("first message = %+v, want the truncation notice", pruned[0])
		}
		// The oldest message must be gone, the newest kept.
		for _, message := range pruned[1:] {
			if strings.Contains(message.Parts[0].Text, "aaaa") {
				t.Fatal("oldest message survived pruning")
			}
		}
		last := pruned[len(pruned)-1]
		if !strings.Contains(last.Parts[0].Text, "cccc") {
			t.Fatalf("newest message missing: %v", rolesOf(pruned))
		}
	})

	t.Run("tool_use and tool_result are dropped together", func(t *testing.T) {
		use, result := toolUseGroup("call_1", 600)
		history := []llmruntime.Message{
			textMessage("user", strings.Repeat("q", 200)),
			use,
			result,
			textMessage("assistant", "answer"),
			textMessage("user", strings.Repeat("z", 200)),
		}
		// Budget forces dropping user1 AND the tool group; the group must not
		// be split in half.
		pruned := pruneHistory(history, 80)
		if hasOrphanToolResult(pruned) {
			t.Fatalf("orphan tool_result after pruning: %v", rolesOf(pruned))
		}
		for _, message := range pruned {
			if message.Role == "tool" {
				t.Fatalf("tool message survived without enough budget: %v", rolesOf(pruned))
			}
		}
	})

	t.Run("a group that fits is kept whole", func(t *testing.T) {
		use, result := toolUseGroup("call_2", 40)
		history := []llmruntime.Message{
			textMessage("user", strings.Repeat("q", 800)), // expensive; must go
			use,
			result,
			textMessage("assistant", "done"),
		}
		pruned := pruneHistory(history, 120)
		if hasOrphanToolResult(pruned) {
			t.Fatalf("orphan tool_result: %v", rolesOf(pruned))
		}
		var sawUse, sawResult bool
		for _, message := range pruned {
			for _, part := range message.Parts {
				sawUse = sawUse || part.Type == "tool_use"
				sawResult = sawResult || part.Type == "tool_result"
			}
		}
		if !sawUse || !sawResult {
			t.Fatalf("group was split or dropped unnecessarily: use=%v result=%v (%v)", sawUse, sawResult, rolesOf(pruned))
		}
	})

	t.Run("newest group survives even over budget", func(t *testing.T) {
		history := []llmruntime.Message{
			textMessage("user", strings.Repeat("x", 4000)),
		}
		pruned := pruneHistory(history, 10)
		if len(pruned) != 1 || pruned[0].Parts[0].Text != history[0].Parts[0].Text {
			t.Fatalf("newest message must always be sent: %v", rolesOf(pruned))
		}
	})

	t.Run("exact budget boundary does not prune", func(t *testing.T) {
		message := textMessage("user", strings.Repeat("a", 400)) // 100 + 4 overhead
		pruned := pruneHistory([]llmruntime.Message{message}, estimateMessageTokens(message))
		if len(pruned) != 1 || pruned[0].Parts[0].Text != message.Parts[0].Text {
			t.Fatal("history exactly at budget must not be pruned")
		}
	})

	t.Run("zero budget disables pruning", func(t *testing.T) {
		history := []llmruntime.Message{textMessage("user", strings.Repeat("a", 4000))}
		if got := pruneHistory(history, 0); len(got) != 1 || got[0].Parts[0].Text != history[0].Parts[0].Text {
			t.Fatal("budget 0 must be a no-op")
		}
	})
}

// TestLoopAppliesHistoryBudget verifies the wiring: a tiny budget prunes the
// provider request while the DB keeps every message.
func TestLoopAppliesHistoryBudget(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{Parts: []llmruntime.Part{{Type: "text", Text: "short answer"}}, StopReason: "end_turn"},
	}}
	loop, conversation := newLoopFixture(t, pool, ws, provider)
	loop.cfg.HistoryTokenBudget = 60

	for _, text := range []string{
		strings.Repeat("first ", 40),
		strings.Repeat("second ", 40),
		strings.Repeat("third ", 40),
	} {
		if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
			[]llmruntime.Part{{Type: "text", Text: text}}, nil, nil, nil, nil); err != nil {
			t.Fatalf("persist user message: %v", err)
		}
	}

	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}

	request := provider.requests[0]
	if request.Messages[0].Parts[0].Text != truncationNotice {
		t.Fatalf("first provider message = %q, want the truncation notice", request.Messages[0].Parts[0].Text)
	}
	if len(request.Messages) >= 4 {
		t.Fatalf("provider got %d messages, want a pruned view", len(request.Messages))
	}
	last := request.Messages[len(request.Messages)-1]
	if !strings.Contains(last.Parts[0].Text, "third") {
		t.Fatalf("newest message missing from provider request: %q", last.Parts[0].Text)
	}

	// Persistence unchanged: 3 user + 1 assistant, no notice row.
	messages, err := loop.repo.Messages(ctx, ws, conversation.ID)
	if err != nil {
		t.Fatalf("Messages: %v", err)
	}
	if len(messages) != 4 {
		t.Fatalf("persisted messages = %d, want 4 (pruning must not touch the DB)", len(messages))
	}
	for _, message := range messages {
		if strings.Contains(string(message.ContentJSON), truncationNotice) {
			t.Fatal("the synthetic truncation notice must never be persisted")
		}
	}
}
