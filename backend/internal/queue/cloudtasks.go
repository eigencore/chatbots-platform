package queue

import (
	"context"
	"fmt"
)

// CloudTasksClient is the production queue (architecture.md §5): Cloud Tasks
// provides max_concurrent_dispatches (hard backpressure), retries with
// backoff, and per-queue rate control. It is a stub until GCP infrastructure
// exists — every method fails loudly so a misconfigured deploy cannot
// silently drop work. Note Cloud Tasks *pushes* HTTP requests to the worker;
// when this lands, Claim-based polling stays local-dev-only and the worker
// gains an HTTP task endpoint wired to the same handlers.
type CloudTasksClient struct{}

func (CloudTasksClient) Enqueue(context.Context, Task) error {
	return fmt.Errorf("cloud tasks client is not implemented yet; use QUEUE_DRIVER=postgres")
}

func (CloudTasksClient) Claim(context.Context, []string, string) (*Task, error) {
	return nil, fmt.Errorf("cloud tasks dispatches via HTTP push; polling is local-dev only")
}

func (CloudTasksClient) Succeed(context.Context, string) error {
	return fmt.Errorf("cloud tasks client is not implemented yet")
}

func (CloudTasksClient) Fail(context.Context, string, error) error {
	return fmt.Errorf("cloud tasks client is not implemented yet")
}
