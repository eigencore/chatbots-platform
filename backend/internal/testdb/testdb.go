// Package testdb provides helpers for repository tests that run against the
// docker-compose Postgres. Tests are skipped unless TEST_DATABASE_URL is set,
// e.g. postgres://chatbots:chatbots@localhost:5432/chatbots_platform?sslmode=disable
package testdb

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func Pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL is not set; skipping repository test")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatalf("connect to test database: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// NewWorkspace creates a throwaway workspace under the default organization
// and removes it (and rows in tables that reference it) when the test ends.
// Register test-specific cleanups after calling this: t.Cleanup is LIFO.
func NewWorkspace(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		t.Fatalf("generate workspace id: %v", err)
	}
	wsID := "test-ws-" + hex.EncodeToString(buf)

	ctx := context.Background()
	_, err := pool.Exec(ctx, `INSERT INTO workspaces (id, name, organization_id) VALUES ($1, $1, 'default')`, wsID)
	if err != nil {
		t.Fatalf("create test workspace: %v", err)
	}
	t.Cleanup(func() {
		for _, table := range []string{
			"audit_events", "contacts", "knowledge_bases", "mcp_servers", "channels", "skills",
			"llm_calls", "conversations", "tool_runs", "ocr_runs", "ocr_bindings", "ocr_extractors",
			"prompt_audit_events", "prompts", "tools", "agents",
		} {
			if _, err := pool.Exec(ctx, `DELETE FROM `+table+` WHERE workspace_id = $1`, wsID); err != nil {
				t.Errorf("cleanup %s: %v", table, err)
			}
		}
		if _, err := pool.Exec(ctx, `DELETE FROM workspaces WHERE id = $1`, wsID); err != nil {
			t.Errorf("cleanup workspace: %v", err)
		}
	})
	return wsID
}
