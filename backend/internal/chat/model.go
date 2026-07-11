// Package chat implements AI conversations: CRUD, message persistence, the
// agent loop (LLM streaming + tool execution) and the SSE endpoint.
//
// Streaming lives in the api service as a deliberate exception to the
// api/worker split — interactive latency, not queue work. The mitigation is
// strict connection discipline: no DB connection or transaction is ever held
// while a provider stream is open (docs/DECISIONS-PENDING.md).
package chat

import (
	"encoding/json"
	"time"
)

type Conversation struct {
	ID          string    `json:"id"`
	WorkspaceID string    `json:"workspaceId"`
	AgentID     string    `json:"agentId"`
	Title       string    `json:"title"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type ChatMessage struct {
	ID             string          `json:"id"`
	ConversationID string          `json:"conversationId"`
	Role           string          `json:"role"`
	ContentJSON    json.RawMessage `json:"contentJson"`
	Model          *string         `json:"model"`
	StopReason     *string         `json:"stopReason"`
	InputTokens    *int            `json:"inputTokens"`
	OutputTokens   *int            `json:"outputTokens"`
	CreatedAt      time.Time       `json:"createdAt"`
}

type CreateConversationRequest struct {
	AgentID string `json:"agentId"`
	Title   string `json:"title"`
}

type UpdateConversationRequest struct {
	Title  *string `json:"title"`
	Status *string `json:"status"`
}

type PostMessageRequest struct {
	Content string `json:"content"`
}
