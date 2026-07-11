// Package worker is the data-plane runtime (architecture.md §3): it consumes
// queues exclusively and runs the expensive work — agent loops, OCR, KB sync.
//
// Golden rule for every handler: NEVER hold a DB connection across an LLM or
// external call. Read state, release the connection, call out, re-acquire,
// write. Handlers receive a context and use the pool per-statement; they must
// not open transactions that span provider calls.
package worker

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

// Handler processes tasks of one kind. Implementations must be idempotent:
// the same task ID can be delivered more than once.
type Handler interface {
	Kind() string
	Handle(ctx context.Context, task queue.Task) error
}

type Worker struct {
	client       queue.Client
	handlers     map[string]Handler
	kinds        []string
	concurrency  int
	pollInterval time.Duration
	workerID     string
	logger       *slog.Logger
}

func New(client queue.Client, workerID string, concurrency int, pollInterval time.Duration, logger *slog.Logger) *Worker {
	if concurrency < 1 {
		concurrency = 1
	}
	if pollInterval <= 0 {
		pollInterval = time.Second
	}
	return &Worker{
		client:       client,
		handlers:     map[string]Handler{},
		concurrency:  concurrency,
		pollInterval: pollInterval,
		workerID:     workerID,
		logger:       logger,
	}
}

func (w *Worker) Register(handler Handler) error {
	kind := handler.Kind()
	if kind == "" {
		return fmt.Errorf("worker: handler has empty kind")
	}
	if _, exists := w.handlers[kind]; exists {
		return fmt.Errorf("worker: handler for %q registered twice", kind)
	}
	w.handlers[kind] = handler
	w.kinds = append(w.kinds, kind)
	return nil
}

// Run polls with bounded concurrency until ctx is cancelled, then drains
// in-flight tasks before returning.
func (w *Worker) Run(ctx context.Context) error {
	if len(w.kinds) == 0 {
		w.logger.Warn("worker started with no handlers registered; idling")
		<-ctx.Done()
		return nil
	}

	slots := make(chan struct{}, w.concurrency)
	for {
		select {
		case <-ctx.Done():
			// Drain: wait for every in-flight task to release its slot.
			for i := 0; i < w.concurrency; i++ {
				slots <- struct{}{}
			}
			return nil
		case slots <- struct{}{}:
		}

		task, err := w.client.Claim(ctx, w.kinds, w.workerID)
		if err != nil {
			<-slots
			if ctx.Err() != nil {
				continue
			}
			w.logger.Error("queue claim failed", "error", err)
			w.sleep(ctx)
			continue
		}
		if task == nil {
			<-slots
			w.sleep(ctx)
			continue
		}

		go func(task queue.Task) {
			defer func() { <-slots }()
			w.process(ctx, task)
		}(*task)
	}
}

func (w *Worker) process(ctx context.Context, task queue.Task) {
	logger := w.logger.With("taskId", task.ID, "kind", task.Kind, "attempt", task.Attempt)
	handler, ok := w.handlers[task.Kind]
	if !ok {
		// Registered kinds drive the claim query, so this only happens on a
		// deploy mismatch; fail the task so it retries or dead-letters.
		w.settle(ctx, task, fmt.Errorf("no handler for kind %q", task.Kind), logger)
		return
	}

	err := handler.Handle(ctx, task)
	w.settle(ctx, task, err, logger)
}

func (w *Worker) settle(ctx context.Context, task queue.Task, taskErr error, logger *slog.Logger) {
	// Settle even when ctx is cancelled mid-flight: use a detached context so
	// shutdown does not strand tasks in 'running' until visibility timeout.
	settleCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()

	if taskErr == nil {
		if err := w.client.Succeed(settleCtx, task.ID); err != nil {
			logger.Error("failed to mark task succeeded", "error", err)
		}
		logger.Info("task succeeded")
		return
	}

	logger.Error("task failed", "error", taskErr)
	if err := w.client.Fail(settleCtx, task.ID, taskErr); err != nil {
		logger.Error("failed to settle failed task", "error", err)
	}
}

func (w *Worker) sleep(ctx context.Context) {
	timer := time.NewTimer(w.pollInterval)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
}
