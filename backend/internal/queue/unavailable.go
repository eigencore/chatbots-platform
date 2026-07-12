package queue

import (
	"context"
	"fmt"
)

// Unavailable is the queue when no driver could be wired (no database pool).
// Every method fails loudly so a misconfigured deploy cannot silently drop
// work — the property the old Cloud Tasks stub used to provide.
type Unavailable struct{}

func (Unavailable) Enqueue(context.Context, Task) error {
	return fmt.Errorf("queue: no queue client configured")
}

func (Unavailable) Claim(context.Context, []string, string) (*Task, error) {
	return nil, fmt.Errorf("queue: no queue client configured")
}

func (Unavailable) Succeed(context.Context, string) error {
	return fmt.Errorf("queue: no queue client configured")
}

func (Unavailable) Fail(context.Context, string, error) error {
	return fmt.Errorf("queue: no queue client configured")
}
