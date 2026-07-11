package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/queue"
)

// fakeQueue is an in-memory queue.Client for worker loop tests.
type fakeQueue struct {
	mu        sync.Mutex
	tasks     []queue.Task
	succeeded []string
	failed    map[string]string
}

func newFakeQueue(tasks ...queue.Task) *fakeQueue {
	return &fakeQueue{tasks: tasks, failed: map[string]string{}}
}

func (f *fakeQueue) Enqueue(_ context.Context, task queue.Task) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.tasks = append(f.tasks, task)
	return nil
}

func (f *fakeQueue) Claim(_ context.Context, kinds []string, _ string) (*queue.Task, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i, task := range f.tasks {
		for _, kind := range kinds {
			if task.Kind == kind {
				f.tasks = append(f.tasks[:i], f.tasks[i+1:]...)
				return &task, nil
			}
		}
	}
	return nil, nil
}

func (f *fakeQueue) Succeed(_ context.Context, taskID string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.succeeded = append(f.succeeded, taskID)
	return nil
}

func (f *fakeQueue) Fail(_ context.Context, taskID string, taskErr error) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.failed[taskID] = taskErr.Error()
	return nil
}

func (f *fakeQueue) snapshot() (succeeded []string, failed map[string]string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	failed = map[string]string{}
	for k, v := range f.failed {
		failed[k] = v
	}
	return append([]string(nil), f.succeeded...), failed
}

type funcHandler struct {
	kind string
	fn   func(context.Context, queue.Task) error
}

func (h funcHandler) Kind() string                                    { return h.kind }
func (h funcHandler) Handle(ctx context.Context, t queue.Task) error { return h.fn(ctx, t) }

func TestWorkerProcessesAndSettlesTasks(t *testing.T) {
	fake := newFakeQueue(
		queue.Task{ID: "t1", Kind: "ok"},
		queue.Task{ID: "t2", Kind: "boom"},
		queue.Task{ID: "t3", Kind: "ok"},
	)

	var handled sync.Map
	w := New(fake, "test-worker", 2, 5*time.Millisecond, slog.New(slog.DiscardHandler))
	if err := w.Register(funcHandler{kind: "ok", fn: func(_ context.Context, task queue.Task) error {
		handled.Store(task.ID, true)
		return nil
	}}); err != nil {
		t.Fatalf("Register() error = %v", err)
	}
	if err := w.Register(funcHandler{kind: "boom", fn: func(context.Context, queue.Task) error {
		return errors.New("kaput")
	}}); err != nil {
		t.Fatalf("Register() error = %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { _ = w.Run(ctx); close(done) }()

	deadline := time.After(3 * time.Second)
	for {
		succeeded, failed := fake.snapshot()
		if len(succeeded) == 2 && len(failed) == 1 {
			break
		}
		select {
		case <-deadline:
			t.Fatalf("timeout: succeeded=%v failed=%v", succeeded, failed)
		case <-time.After(10 * time.Millisecond):
		}
	}
	cancel()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("worker did not drain and stop after cancel")
	}

	_, failed := fake.snapshot()
	if failed["t2"] != "kaput" {
		t.Fatalf("failed[t2] = %q, want kaput", failed["t2"])
	}
	if _, ok := handled.Load("t1"); !ok {
		t.Fatal("t1 was not handled")
	}
}

func TestWorkerRegisterRejectsDuplicates(t *testing.T) {
	w := New(newFakeQueue(), "w", 1, time.Millisecond, slog.New(slog.DiscardHandler))
	handler := funcHandler{kind: "dup", fn: func(context.Context, queue.Task) error { return nil }}
	if err := w.Register(handler); err != nil {
		t.Fatalf("first Register() error = %v", err)
	}
	if err := w.Register(handler); err == nil {
		t.Fatal("second Register() error = nil, want duplicate error")
	}
}

func TestWorkerBoundsConcurrency(t *testing.T) {
	const total = 20
	tasks := make([]queue.Task, 0, total)
	for i := 0; i < total; i++ {
		tasks = append(tasks, queue.Task{ID: fmt.Sprintf("t%d", i), Kind: "slow"})
	}
	fake := newFakeQueue(tasks...)

	var mu sync.Mutex
	inFlight, peak := 0, 0
	w := New(fake, "w", 3, time.Millisecond, slog.New(slog.DiscardHandler))
	_ = w.Register(funcHandler{kind: "slow", fn: func(context.Context, queue.Task) error {
		mu.Lock()
		inFlight++
		if inFlight > peak {
			peak = inFlight
		}
		mu.Unlock()
		time.Sleep(20 * time.Millisecond)
		mu.Lock()
		inFlight--
		mu.Unlock()
		return nil
	}})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { _ = w.Run(ctx); close(done) }()

	deadline := time.After(5 * time.Second)
	for {
		succeeded, _ := fake.snapshot()
		if len(succeeded) == total {
			break
		}
		select {
		case <-deadline:
			t.Fatalf("timeout: %d/%d succeeded", len(succeeded), total)
		case <-time.After(10 * time.Millisecond):
		}
	}
	cancel()
	<-done

	if peak > 3 {
		t.Fatalf("peak concurrency = %d, want <= 3", peak)
	}
	if peak < 2 {
		t.Fatalf("peak concurrency = %d, expected parallelism", peak)
	}
}
