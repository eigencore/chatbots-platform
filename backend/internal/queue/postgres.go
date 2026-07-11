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
	if task.Kind == "" {
		return fmt.Errorf("queue: task kind is required")
	}
	if task.ID == "" {
		taskID, err := id.New("task")
		if err != nil {
			return err
		}
		task.ID = taskID
	}
	if task.MaxAttempts <= 0 {
		task.MaxAttempts = 5
	}
	payload := task.PayloadJSON
	if len(payload) == 0 {
		payload = []byte(`{}`)
	}
	var workspaceID *string
	if task.WorkspaceID != "" {
		workspaceID = &task.WorkspaceID
	}
	// Re-enqueueing an existing operation ID is a no-op (idempotency).
	_, err := c.pool.Exec(ctx, `
		INSERT INTO queue_tasks (id, kind, workspace_id, payload_json, max_attempts)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (id) DO NOTHING
	`, task.ID, task.Kind, workspaceID, payload, task.MaxAttempts)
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
