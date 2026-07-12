package chat

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
)

type fakeEmbedder struct{ vec []float32 }

func (f fakeEmbedder) ID() string { return "openai" }

func (f fakeEmbedder) Embed(_ context.Context, req llmruntime.EmbedRequest) ([][]float32, error) {
	out := make([][]float32, len(req.Inputs))
	for i := range out {
		out[i] = f.vec
	}
	return out, nil
}

// TestLoopKBSearchTool is the end-to-end wiring test: agent with a
// knowledge_base capability + ingested chunk → the model calls kb.search →
// results stream as a tool_result and persist like any other tool.
func TestLoopKBSearchTool(t *testing.T) {
	pool := testdb.Pool(t)
	workspaceID := testdb.NewWorkspace(t, pool)
	ctx := context.Background()

	embedders := llmruntime.EmbedderSet{"openai": fakeEmbedder{vec: []float32{1, 0, 0}}}
	registry := nativetools.DefaultRegistry(pool, embedders)
	if _, err := toolexec.SyncCatalog(ctx, pool, registry); err != nil {
		t.Fatalf("sync native catalog: %v", err)
	}

	provider := &fakeProvider{results: []llmruntime.ChatResult{
		{
			Parts: []llmruntime.Part{
				{Type: "tool_use", ID: "call_kb", Name: "kb.search", Input: json.RawMessage(`{"query":"refund"}`)},
			},
			StopReason: "tool_use",
		},
		{
			Parts:      []llmruntime.Part{{Type: "text", Text: "Refunds take 5 days."}},
			StopReason: "end_turn",
		},
	}}
	loop, conversation, agent := newLoopFixtureWithRegistry(t, pool, workspaceID, provider, registry)

	// Attach a knowledge base with one embedded chunk to the agent version.
	kbRepo := knowledgebases.NewRepository(pool)
	kb, err := kbRepo.Create(ctx, workspaceID, knowledgebases.UpsertKnowledgeBaseRequest{Name: "Loop KB " + workspaceID})
	if err != nil {
		t.Fatalf("create kb: %v", err)
	}
	doc, err := kbRepo.CreateDocument(ctx, workspaceID, kb.ID, knowledgebases.CreateDocumentRequest{
		Title: "Refund Policy", Content: "refund policy for premium plans",
	})
	if err != nil {
		t.Fatalf("create doc: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO kb_chunks (id, workspace_id, kb_id, document_id, chunk_index, content,
			token_count, embedding, embedding_model)
		VALUES ($1,$2,$3,$4,0,'refund policy for premium plans',5,$5::halfvec,'openai/text-embedding-3-small')
	`, "chunk-"+doc.ID, workspaceID, kb.ID, doc.ID, kbingest.EncodeVector([]float32{1, 0, 0})); err != nil {
		t.Fatalf("insert chunk: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO agent_capabilities (id, agent_version_id, capability_type, capability_id)
		VALUES ('cap-kb-' || $1, $1, 'knowledge_base', $2)
	`, agent.LatestVersion.ID, kb.ID); err != nil {
		t.Fatalf("attach kb capability: %v", err)
	}

	if _, err := loop.repo.AppendMessage(ctx, conversation.ID, "", "user",
		[]llmruntime.Part{{Type: "text", Text: "what is the refund policy?"}}, nil, nil, nil, nil); err != nil {
		t.Fatalf("persist user message: %v", err)
	}

	var events []capturedEvent
	if err := loop.Run(ctx, conversation, captureEmitter(&events)); err != nil {
		t.Fatalf("Run: %v", err)
	}

	t.Run("kb.search is declared to the provider alongside catalog tools", func(t *testing.T) {
		if len(provider.requests) != 2 {
			t.Fatalf("provider calls = %d, want 2", len(provider.requests))
		}
		var names []string
		for _, tool := range provider.requests[0].Tools {
			names = append(names, tool.Name)
		}
		if !contains(names, "kb.search") || !contains(names, "adder") {
			t.Fatalf("tools = %v, want kb.search and adder", names)
		}
	})

	t.Run("tool_result event carries the chunks", func(t *testing.T) {
		var found bool
		for _, event := range events {
			if event.event != "tool_result" {
				continue
			}
			found = true
			if isError, _ := event.payload["isError"].(bool); isError {
				t.Fatalf("tool_result isError: %v", event.payload)
			}
			content, _ := json.Marshal(event.payload["content"])
			if !strings.Contains(string(content), "refund policy for premium plans") ||
				!strings.Contains(string(content), doc.ID) {
				t.Fatalf("tool_result content = %s, want the ingested chunk + document id", content)
			}
		}
		if !found {
			t.Fatal("no tool_result event emitted")
		}
	})

	t.Run("result persists as a tool message and is audited", func(t *testing.T) {
		messages, err := loop.repo.Messages(ctx, workspaceID, conversation.ID)
		if err != nil {
			t.Fatalf("Messages: %v", err)
		}
		var toolMessage *ChatMessage
		for i := range messages {
			if messages[i].Role == "tool" {
				toolMessage = &messages[i]
			}
		}
		if toolMessage == nil {
			t.Fatal("no persisted tool message")
		}
		if !strings.Contains(string(toolMessage.ContentJSON), "refund policy for premium plans") {
			t.Fatalf("persisted tool message = %s, want chunk content", toolMessage.ContentJSON)
		}

		var status string
		if err := pool.QueryRow(ctx, `
			SELECT status FROM tool_runs WHERE conversation_id = $1
		`, conversation.ID).Scan(&status); err != nil {
			t.Fatalf("query tool_runs: %v", err)
		}
		if status != "succeeded" {
			t.Fatalf("tool run status = %q, want succeeded", status)
		}
	})

	t.Run("scope argument was injected, not model-controlled", func(t *testing.T) {
		var argsJSON string
		if err := pool.QueryRow(ctx, `
			SELECT args_json::text FROM tool_runs WHERE conversation_id = $1
		`, conversation.ID).Scan(&argsJSON); err != nil {
			t.Fatalf("query tool_runs args: %v", err)
		}
		if !strings.Contains(argsJSON, kb.ID) {
			t.Fatalf("tool_runs args = %s, want injected KB scope %s", argsJSON, kb.ID)
		}
	})
}

func contains(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}
