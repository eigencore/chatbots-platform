package queue

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

func TestBackoff(t *testing.T) {
	tests := []struct {
		attempt int
		want    time.Duration
	}{
		{attempt: 1, want: 30 * time.Second},
		{attempt: 2, want: time.Minute},
		{attempt: 3, want: 2 * time.Minute},
		{attempt: 10, want: 10 * time.Minute},
		{attempt: 40, want: 10 * time.Minute}, // shift overflow guarded
	}
	for _, tt := range tests {
		if got := Backoff(tt.attempt); got != tt.want {
			t.Errorf("Backoff(%d) = %v, want %v", tt.attempt, got, tt.want)
		}
	}
}

func TestPostgresQueueLifecycle(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	client := NewPostgresClient(pool, time.Minute)
	kind := "test-kind-" + t.Name()
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM queue_tasks WHERE kind=$1`, kind)
	})

	if err := client.Enqueue(ctx, Task{ID: "task-1-" + kind, Kind: kind, PayloadJSON: []byte(`{"n":1}`), MaxAttempts: 2}); err != nil {
		t.Fatalf("Enqueue() error = %v", err)
	}

	t.Run("enqueue same id is idempotent", func(t *testing.T) {
		if err := client.Enqueue(ctx, Task{ID: "task-1-" + kind, Kind: kind}); err != nil {
			t.Fatalf("second Enqueue() error = %v", err)
		}
		var count int
		if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM queue_tasks WHERE kind=$1`, kind).Scan(&count); err != nil {
			t.Fatalf("count: %v", err)
		}
		if count != 1 {
			t.Fatalf("tasks = %d, want 1", count)
		}
	})

	t.Run("claim marks running and is exclusive", func(t *testing.T) {
		task, err := client.Claim(ctx, []string{kind}, "w1")
		if err != nil {
			t.Fatalf("Claim() error = %v", err)
		}
		if task == nil || task.Attempt != 1 {
			t.Fatalf("claimed = %+v, want attempt 1", task)
		}
		again, err := client.Claim(ctx, []string{kind}, "w2")
		if err != nil {
			t.Fatalf("second Claim() error = %v", err)
		}
		if again != nil {
			t.Fatalf("second Claim() = %+v, want nil (task is running)", again)
		}
	})

	t.Run("fail requeues with backoff then dead-letters", func(t *testing.T) {
		taskID := "task-1-" + kind
		if err := client.Fail(ctx, taskID, errors.New("provider down")); err != nil {
			t.Fatalf("Fail() error = %v", err)
		}
		var status string
		var runAt time.Time
		if err := pool.QueryRow(ctx, `SELECT status, run_at FROM queue_tasks WHERE id=$1`, taskID).Scan(&status, &runAt); err != nil {
			t.Fatalf("read task: %v", err)
		}
		if status != "queued" {
			t.Fatalf("status after first fail = %q, want queued", status)
		}
		if !runAt.After(time.Now()) {
			t.Fatalf("run_at = %v, want future (backoff)", runAt)
		}

		// Make it due now, claim (attempt 2 = max), fail again → dead letter.
		if _, err := pool.Exec(ctx, `UPDATE queue_tasks SET run_at=NOW() WHERE id=$1`, taskID); err != nil {
			t.Fatalf("reset run_at: %v", err)
		}
		task, err := client.Claim(ctx, []string{kind}, "w1")
		if err != nil || task == nil {
			t.Fatalf("Claim() = (%+v, %v), want task", task, err)
		}
		if err := client.Fail(ctx, task.ID, errors.New("still down")); err != nil {
			t.Fatalf("Fail() error = %v", err)
		}
		var lastError string
		if err := pool.QueryRow(ctx, `SELECT status, COALESCE(last_error,'') FROM queue_tasks WHERE id=$1`, taskID).Scan(&status, &lastError); err != nil {
			t.Fatalf("read task: %v", err)
		}
		if status != "dead_lettered" || lastError != "still down" {
			t.Fatalf("task = (%s, %q), want dead_lettered with error", status, lastError)
		}
	})

	t.Run("succeed completes", func(t *testing.T) {
		if err := client.Enqueue(ctx, Task{ID: "task-2-" + kind, Kind: kind}); err != nil {
			t.Fatalf("Enqueue() error = %v", err)
		}
		task, err := client.Claim(ctx, []string{kind}, "w1")
		if err != nil || task == nil {
			t.Fatalf("Claim() = (%+v, %v), want task", task, err)
		}
		if err := client.Succeed(ctx, task.ID); err != nil {
			t.Fatalf("Succeed() error = %v", err)
		}
		var status string
		if err := pool.QueryRow(ctx, `SELECT status FROM queue_tasks WHERE id=$1`, task.ID).Scan(&status); err != nil {
			t.Fatalf("read task: %v", err)
		}
		if status != "succeeded" {
			t.Fatalf("status = %q, want succeeded", status)
		}
	})

	t.Run("stale running task is reclaimed after visibility timeout", func(t *testing.T) {
		shortClient := NewPostgresClient(pool, 50*time.Millisecond)
		if err := shortClient.Enqueue(ctx, Task{ID: "task-3-" + kind, Kind: kind}); err != nil {
			t.Fatalf("Enqueue() error = %v", err)
		}
		task, err := shortClient.Claim(ctx, []string{kind}, "crashed-worker")
		if err != nil || task == nil {
			t.Fatalf("Claim() = (%+v, %v), want task", task, err)
		}
		time.Sleep(100 * time.Millisecond)
		reclaimed, err := shortClient.Claim(ctx, []string{kind}, "healthy-worker")
		if err != nil {
			t.Fatalf("reclaim Claim() error = %v", err)
		}
		if reclaimed == nil || reclaimed.ID != task.ID {
			t.Fatalf("reclaimed = %+v, want %s", reclaimed, task.ID)
		}
		if reclaimed.Attempt != 2 {
			t.Fatalf("reclaimed attempt = %d, want 2", reclaimed.Attempt)
		}
	})
}
