package toolexec

import (
	"context"
	"fmt"
)

// SecretResolver resolves a secret reference (e.g. a Secret Manager resource
// name) to its value at execution time. Raw secret values never live in tool
// config, logs, or the database (docs/tools-redesign.md §7).
type SecretResolver interface {
	Resolve(ctx context.Context, ref string) (string, error)
}

// UnconfiguredResolver is the production stub until the Secret Manager
// integration lands: any secret reference fails loudly instead of silently.
type UnconfiguredResolver struct{}

func (UnconfiguredResolver) Resolve(_ context.Context, ref string) (string, error) {
	return "", fmt.Errorf("secret resolution is not configured (ref %q)", ref)
}

// StaticResolver serves secrets from a fixed map. Local development and tests.
type StaticResolver map[string]string

func (s StaticResolver) Resolve(_ context.Context, ref string) (string, error) {
	value, ok := s[ref]
	if !ok {
		return "", fmt.Errorf("unknown secret %q", ref)
	}
	return value, nil
}
