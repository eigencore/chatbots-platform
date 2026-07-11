package kbingest

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

const (
	IngestTaskKind  = "kb.ingest_document"
	ReembedTaskKind = "kb.reembed"
)

type IngestPayload struct {
	DocumentID string `json:"documentId"`
}

type ReembedPayload struct {
	KnowledgeBaseID string `json:"knowledgeBaseId"`
}

// IngestTaskID derives the idempotent queue task id for a document.
func IngestTaskID(documentID string) string { return "task-" + documentID }

// NewIngestTask schedules ingestion of one document.
func NewIngestTask(workspaceID, documentID string) (queue.Task, error) {
	payload, err := json.Marshal(IngestPayload{DocumentID: documentID})
	if err != nil {
		return queue.Task{}, err
	}
	return queue.Task{
		ID:          IngestTaskID(documentID),
		Kind:        IngestTaskKind,
		WorkspaceID: workspaceID,
		PayloadJSON: payload,
		MaxAttempts: 4,
	}, nil
}

// NewReembedTask schedules a re-embed sweep after a KB embedding-config
// change. taskID must be unique per change (repeated model flips each get
// their own sweep).
func NewReembedTask(taskID, workspaceID, kbID string) (queue.Task, error) {
	payload, err := json.Marshal(ReembedPayload{KnowledgeBaseID: kbID})
	if err != nil {
		return queue.Task{}, err
	}
	return queue.Task{
		ID:          taskID,
		Kind:        ReembedTaskKind,
		WorkspaceID: workspaceID,
		PayloadJSON: payload,
		MaxAttempts: 4,
	}, nil
}

// IngestHandler adapts Runner.IngestDocument to the worker.
type IngestHandler struct {
	runner *Runner
}

func NewIngestHandler(runner *Runner) IngestHandler {
	return IngestHandler{runner: runner}
}

func (IngestHandler) Kind() string { return IngestTaskKind }

func (h IngestHandler) Handle(ctx context.Context, task queue.Task) error {
	var payload IngestPayload
	if err := json.Unmarshal(task.PayloadJSON, &payload); err != nil {
		return fmt.Errorf("kb ingest payload: %w", err)
	}
	if payload.DocumentID == "" {
		return fmt.Errorf("kb ingest payload is missing documentId")
	}
	finalAttempt := task.Attempt >= task.MaxAttempts
	return h.runner.IngestDocument(ctx, payload.DocumentID, finalAttempt)
}

// ReembedHandler adapts Runner.Reembed to the worker.
type ReembedHandler struct {
	runner *Runner
}

func NewReembedHandler(runner *Runner) ReembedHandler {
	return ReembedHandler{runner: runner}
}

func (ReembedHandler) Kind() string { return ReembedTaskKind }

func (h ReembedHandler) Handle(ctx context.Context, task queue.Task) error {
	var payload ReembedPayload
	if err := json.Unmarshal(task.PayloadJSON, &payload); err != nil {
		return fmt.Errorf("kb reembed payload: %w", err)
	}
	if payload.KnowledgeBaseID == "" {
		return fmt.Errorf("kb reembed payload is missing knowledgeBaseId")
	}
	return h.runner.Reembed(ctx, payload.KnowledgeBaseID)
}
