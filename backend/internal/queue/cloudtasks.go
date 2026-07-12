package queue

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	cloudtasks "cloud.google.com/go/cloudtasks/apiv2"
	"cloud.google.com/go/cloudtasks/apiv2/cloudtaskspb"
	"github.com/googleapis/gax-go/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// PushPath is the worker endpoint Cloud Tasks POSTs task deliveries to.
const PushPath = "/internal/tasks/execute"

// PushPayload is the body of a Cloud Tasks delivery: just enough to load the
// real task from queue_tasks — the DB row stays the source of truth.
type PushPayload struct {
	TaskID string `json:"taskId"`
	Kind   string `json:"kind"`
}

// TaskCreator is the narrow slice of the GCP Cloud Tasks client the driver
// uses; tests inject a fake.
type TaskCreator interface {
	CreateTask(ctx context.Context, req *cloudtaskspb.CreateTaskRequest, opts ...gax.CallOption) (*cloudtaskspb.Task, error)
}

// TaskRecorder persists the queue_tasks row that mirrors every dispatched
// task. Implemented by PostgresClient; tests inject a fake.
type TaskRecorder interface {
	Record(ctx context.Context, task Task) error
}

type CloudTasksConfig struct {
	Project        string
	Location       string
	QueuePrefix    string
	WorkerURL      string
	ServiceAccount string
}

func (c CloudTasksConfig) validate() error {
	for name, value := range map[string]string{
		"project":         c.Project,
		"location":        c.Location,
		"queue prefix":    c.QueuePrefix,
		"worker url":      c.WorkerURL,
		"service account": c.ServiceAccount,
	} {
		if value == "" {
			return fmt.Errorf("queue: cloud tasks %s is required", name)
		}
	}
	return nil
}

// CloudTasksClient is the production queue (architecture.md §5): Cloud Tasks
// provides max_concurrent_dispatches (hard backpressure), retries with
// backoff, and per-queue rate control — configured on the queues themselves
// (deploy/gcp/05-queues.sh), not here. Enqueue writes the queue_tasks row
// first (observability + idempotency record) and then creates a named Cloud
// Tasks task that POSTs to the worker with an OIDC token. Retry/backoff and
// dead-letter bookkeeping happen in the worker push endpoint; this client
// never claims or settles.
type CloudTasksClient struct {
	records TaskRecorder
	creator TaskCreator
	cfg     CloudTasksConfig
}

// NewCloudTasksClient dials the real GCP API. Credentials come from the
// runtime service account (Cloud Run) or Application Default Credentials.
func NewCloudTasksClient(ctx context.Context, pool *pgxpool.Pool, cfg CloudTasksConfig) (*CloudTasksClient, error) {
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	if pool == nil {
		return nil, fmt.Errorf("queue: cloud tasks driver requires a database pool for the task record")
	}
	gcp, err := cloudtasks.NewClient(ctx)
	if err != nil {
		return nil, fmt.Errorf("queue: create cloud tasks client: %w", err)
	}
	return &CloudTasksClient{records: NewPostgresClient(pool, 0), creator: gcp, cfg: cfg}, nil
}

// NewCloudTasksClientWithCreator wires explicit dependencies; used by tests.
func NewCloudTasksClientWithCreator(records TaskRecorder, creator TaskCreator, cfg CloudTasksConfig) (*CloudTasksClient, error) {
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return &CloudTasksClient{records: records, creator: creator, cfg: cfg}, nil
}

// QueueID maps a task kind to its Cloud Tasks queue name: one queue per kind
// so OCR and ingestion get independent rate limits and backpressure. Must
// stay in sync with deploy/gcp/05-queues.sh.
func QueueID(prefix string, kind string) string {
	replacer := strings.NewReplacer(".", "-", "_", "-")
	return prefix + "-" + replacer.Replace(kind)
}

func (c *CloudTasksClient) Enqueue(ctx context.Context, task Task) error {
	task, err := prepare(task)
	if err != nil {
		return err
	}

	// DB row first: if CreateTask fails the row stays 'queued' with no
	// dispatcher, which the runbook's stuck-queue query surfaces; the caller
	// also gets the error and reports the operation as failed.
	if err := c.records.Record(ctx, task); err != nil {
		return err
	}

	body, err := json.Marshal(PushPayload{TaskID: task.ID, Kind: task.Kind})
	if err != nil {
		return fmt.Errorf("queue: marshal push payload: %w", err)
	}

	queuePath := fmt.Sprintf("projects/%s/locations/%s/queues/%s",
		c.cfg.Project, c.cfg.Location, QueueID(c.cfg.QueuePrefix, task.Kind))
	// Named task: the task ID (charset [a-z0-9_-], valid for Cloud Tasks
	// names) makes re-enqueueing the same operation a dedupe on the GCP side
	// too — AlreadyExists is success, mirroring ON CONFLICT DO NOTHING.
	req := &cloudtaskspb.CreateTaskRequest{
		Parent: queuePath,
		Task: &cloudtaskspb.Task{
			Name: queuePath + "/tasks/" + task.ID,
			MessageType: &cloudtaskspb.Task_HttpRequest{
				HttpRequest: &cloudtaskspb.HttpRequest{
					Url:        c.cfg.WorkerURL + PushPath,
					HttpMethod: cloudtaskspb.HttpMethod_POST,
					Headers:    map[string]string{"Content-Type": "application/json"},
					Body:       body,
					AuthorizationHeader: &cloudtaskspb.HttpRequest_OidcToken{
						OidcToken: &cloudtaskspb.OidcToken{
							ServiceAccountEmail: c.cfg.ServiceAccount,
							Audience:            c.cfg.WorkerURL,
						},
					},
				},
			},
		},
	}

	// Golden rule: Record released its connection per-statement; no DB
	// connection is held across this external call.
	if _, err := c.creator.CreateTask(ctx, req); err != nil {
		if status.Code(err) == codes.AlreadyExists {
			return nil
		}
		return fmt.Errorf("queue: create cloud task %s: %w", task.ID, err)
	}
	return nil
}

// Claim/Succeed/Fail belong to the polling loop; in cloudtasks mode dispatch
// is HTTP push and settlement happens in the worker push endpoint via
// ClaimByID/Succeed/FailPush on the postgres record.
func (c *CloudTasksClient) Claim(context.Context, []string, string) (*Task, error) {
	return nil, fmt.Errorf("queue: cloud tasks dispatches via HTTP push; polling is postgres-driver only")
}

func (c *CloudTasksClient) Succeed(context.Context, string) error {
	return fmt.Errorf("queue: cloud tasks settlement happens in the worker push endpoint")
}

func (c *CloudTasksClient) Fail(context.Context, string, error) error {
	return fmt.Errorf("queue: cloud tasks settlement happens in the worker push endpoint")
}
