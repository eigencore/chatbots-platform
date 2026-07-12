package queue

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PostgresClient implements Client on the queue_tasks table for local
// development. Claiming uses FOR UPDATE SKIP LOCKED so concurrent workers
// never double-claim, and tasks stuck in 'running' longer than the visibility
// timeout (a crashed worker) are reclaimed.
type PostgresClient struct {
	pool              *pgxpool.Pool
	visibilityTimeout time.Duration
}

func NewPostgresClient(pool *pgxpool.Pool, visibilityTimeout time.Duration) *PostgresClient {
	if visibilityTimeout <= 0 {
		visibilityTimeout = 10 * time.Minute
	}
	return &PostgresClient{pool: pool, visibilityTimeout: visibilityTimeout}
}

func (c *PostgresClient) Enqueue(ctx context.Context, task Task) error {
	task, err := prepare(task)
	if err != nil {
		return err
	}
	return c.Record(ctx, task)
}

// prepare fills the defaults every driver applies before persisting a task.
func prepare(task Task) (Task, error) {
	if task.Kind == "" {
		return Task{}, fmt.Errorf("queue: task kind is required")
	}
	if task.ID == "" {
		taskID, err := id.New("task")
		if err != nil {
			return Task{}, err
		}
		task.ID = taskID
	}
	if task.MaxAttempts <= 0 {
		task.MaxAttempts = 5
	}
	if len(task.PayloadJSON) == 0 {
		task.PayloadJSON = []byte(`{}`)
	}
	return task, nil
}

// Record inserts the queue_tasks row. In postgres mode this IS the enqueue;
// in cloudtasks mode it is the observability/idempotency record that
// accompanies the Cloud Tasks dispatch.
func (c *PostgresClient) Record(ctx context.Context, task Task) error {
	var workspaceID *string
	if task.WorkspaceID != "" {
		workspaceID = &task.WorkspaceID
	}
	// Re-enqueueing an existing operation ID is a no-op (idempotency).
	_, err := c.pool.Exec(ctx, `
		INSERT INTO queue_tasks (id, kind, workspace_id, payload_json, max_attempts)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (id) DO NOTHING
	`, task.ID, task.Kind, workspaceID, task.PayloadJSON, task.MaxAttempts)
	return err
}

func (c *PostgresClient) Claim(ctx context.Context, kinds []string, workerID string) (*Task, error) {
	if len(kinds) == 0 {
		return nil, fmt.Errorf("queue: at least one kind is required")
	}
	var task Task
	var workspaceID *string
	err := c.pool.QueryRow(ctx, `
		UPDATE queue_tasks SET status='running', attempts=attempts+1, locked_at=NOW(), locked_by=$2
		WHERE id = (
			SELECT id FROM queue_tasks
			WHERE kind = ANY($1)
			  AND (
				(status = 'queued' AND run_at <= NOW())
				OR (status = 'running' AND locked_at < NOW() - $3::interval)
			  )
			ORDER BY run_at
			LIMIT 1
			FOR UPDATE SKIP LOCKED
		)
		RETURNING id, kind, workspace_id, payload_json, attempts, max_attempts
	`, kinds, workerID, c.visibilityTimeout.String()).Scan(
		&task.ID, &task.Kind, &workspaceID, &task.PayloadJSON, &task.Attempt, &task.MaxAttempts,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if workspaceID != nil {
		task.WorkspaceID = *workspaceID
	}
	return &task, nil
}

func (c *PostgresClient) Succeed(ctx context.Context, taskID string) error {
	_, err := c.pool.Exec(ctx, `
		UPDATE queue_tasks SET status='succeeded', completed_at=NOW(), locked_at=NULL, locked_by=NULL
		WHERE id=$1 AND status='running'
	`, taskID)
	return err
}

// ErrTaskNotFound is returned by ClaimByID when no queue_tasks row exists for
// the ID a push delivery names.
var ErrTaskNotFound = errors.New("queue: task not found")

// ErrTaskSettled is returned by ClaimByID when the task already reached a
// terminal state (succeeded or dead_lettered); a push redelivery must be
// acknowledged without re-executing.
var ErrTaskSettled = errors.New("queue: task already settled")

// ClaimByID claims one specific task for a push delivery (Cloud Tasks mode).
// Unlike Claim it does not respect run_at or the visibility timeout — the
// external queue decides when a task is due. Concurrent redelivery of the
// same ID can double-claim; handlers are idempotent by contract.
func (c *PostgresClient) ClaimByID(ctx context.Context, taskID string, workerID string) (*Task, error) {
	var task Task
	var workspaceID *string
	err := c.pool.QueryRow(ctx, `
		UPDATE queue_tasks SET status='running', attempts=attempts+1, locked_at=NOW(), locked_by=$2
		WHERE id=$1 AND status NOT IN ('succeeded', 'dead_lettered')
		RETURNING id, kind, workspace_id, payload_json, attempts, max_attempts
	`, taskID, workerID).Scan(
		&task.ID, &task.Kind, &workspaceID, &task.PayloadJSON, &task.Attempt, &task.MaxAttempts,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		var status string
		err := c.pool.QueryRow(ctx, `SELECT status FROM queue_tasks WHERE id=$1`, taskID).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrTaskNotFound
		}
		if err != nil {
			return nil, err
		}
		return nil, ErrTaskSettled
	}
	if err != nil {
		return nil, err
	}
	if workspaceID != nil {
		task.WorkspaceID = *workspaceID
	}
	return &task, nil
}

// FailPush records a failed push attempt. Cloud Tasks owns retry scheduling,
// so the row goes back to 'queued' (meaning: awaiting redelivery) unless
// deadLetter is true — the worker sets it on the delivery it knows to be the
// last one (X-CloudTasks-TaskRetryCount vs CLOUD_TASKS_MAX_ATTEMPTS).
func (c *PostgresClient) FailPush(ctx context.Context, taskID string, taskErr error, deadLetter bool) error {
	message := ""
	if taskErr != nil {
		message = taskErr.Error()
	}
	_, err := c.pool.Exec(ctx, `
		UPDATE queue_tasks SET
			status = CASE WHEN $3 THEN 'dead_lettered' ELSE 'queued' END,
			completed_at = CASE WHEN $3 THEN NOW() ELSE NULL END,
			last_error = $2,
			locked_at = NULL,
			locked_by = NULL
		WHERE id=$1 AND status='running'
	`, taskID, message, deadLetter)
	return err
}

func (c *PostgresClient) Fail(ctx context.Context, taskID string, taskErr error) error {
	message := ""
	if taskErr != nil {
		message = taskErr.Error()
	}
	_, err := c.pool.Exec(ctx, `
		UPDATE queue_tasks SET
			status = CASE WHEN attempts >= max_attempts THEN 'dead_lettered' ELSE 'queued' END,
			run_at = CASE WHEN attempts >= max_attempts THEN run_at
				ELSE NOW() + (30 * (2 ^ LEAST(attempts - 1, 5)))::int * interval '1 second' END,
			completed_at = CASE WHEN attempts >= max_attempts THEN NOW() ELSE NULL END,
			last_error = $2,
			locked_at = NULL,
			locked_by = NULL
		WHERE id=$1 AND status='running'
	`, taskID, message)
	return err
}
