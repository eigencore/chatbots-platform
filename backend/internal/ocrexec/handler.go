package ocrexec

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

// TaskKind is the queue task kind consumed by the OCR worker handler.
const TaskKind = "ocr.run"

// TaskPayload is the queue payload; the run row is the state machine, so the
// payload carries only the pointer.
type TaskPayload struct {
	RunID string `json:"runId"`
}

// TaskID derives the idempotent queue task ID for a run.
func TaskID(runID string) string { return "task-" + runID }

// NewTask builds the queue task that schedules a run.
func NewTask(workspaceID, runID string) (queue.Task, error) {
	payload, err := json.Marshal(TaskPayload{RunID: runID})
	if err != nil {
		return queue.Task{}, err
	}
	return queue.Task{
		ID:          TaskID(runID),
		Kind:        TaskKind,
		WorkspaceID: workspaceID,
		PayloadJSON: payload,
		MaxAttempts: 4,
	}, nil
}

// Handler adapts Runner to the worker.
type Handler struct {
	runner *Runner
}

func NewHandler(runner *Runner) Handler {
	return Handler{runner: runner}
}

func (Handler) Kind() string { return TaskKind }

func (h Handler) Handle(ctx context.Context, task queue.Task) error {
	var payload TaskPayload
	if err := json.Unmarshal(task.PayloadJSON, &payload); err != nil {
		return fmt.Errorf("ocr task payload: %w", err)
	}
	if payload.RunID == "" {
		return fmt.Errorf("ocr task payload is missing runId")
	}
	finalAttempt := task.Attempt >= task.MaxAttempts
	return h.runner.Execute(ctx, payload.RunID, finalAttempt)
}
