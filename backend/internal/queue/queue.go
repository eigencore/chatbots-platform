// Package queue abstracts the async task queue (architecture.md §5): Cloud
// Tasks in production, a Postgres-backed poller in local development. Both
// provide the properties v1 lacked — bounded concurrency, retries with
// backoff, and dead-lettering instead of fake-200s.
package queue

import (
	"context"
	"encoding/json"
	"time"
)

// Task is one unit of async work. ID doubles as the operation ID for
// idempotency: handlers must tolerate re-delivery of the same ID.
type Task struct {
	ID          string
	Kind        string
	WorkspaceID string
	PayloadJSON json.RawMessage
	Attempt     int
	MaxAttempts int
}

// Client is the queue seen from both sides: producers Enqueue, the worker
// Claims and then settles each task with Succeed or Fail.
type Client interface {
	Enqueue(ctx context.Context, task Task) error
	// Claim returns the next due task, or nil when the queue is empty.
	Claim(ctx context.Context, kinds []string, workerID string) (*Task, error)
	Succeed(ctx context.Context, taskID string) error
	// Fail re-queues with backoff until attempts reach max_attempts, then
	// dead-letters the task.
	Fail(ctx context.Context, taskID string, taskErr error) error
}

// Backoff returns the delay before retry n (1-based): 30s, 1m, 2m, 4m, ...
// capped at 10m.
func Backoff(attempt int) time.Duration {
	delay := 30 * time.Second << (attempt - 1)
	if delay > 10*time.Minute || delay <= 0 {
		return 10 * time.Minute
	}
	return delay
}
