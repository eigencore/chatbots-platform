package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/config"
	"github.com/aleon/chatbots-platform/backend/internal/queue"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

// TestAuthRequiredEndToEnd exercises the full AUTH_MODE=required flow through
// the real router: register → session → workspace RBAC.
func TestAuthRequiredEndToEnd(t *testing.T) {
	pool := testdb.Pool(t)
	cfg := config.Config{
		AppEnv:              "development",
		AuthMode:            "required",
		AuthAllowOpenSignup: true, // the shared dev DB may already have users
		RequestTimeout:      15 * time.Second,
		QueueDriver:         "postgres",
	}
	queueClient := queue.NewPostgresClient(pool, 0)
	server := httptest.NewServer(NewServer(cfg, pool, queueClient, slog.New(slog.NewTextHandler(io.Discard, nil))))
	t.Cleanup(server.Close)

	email := "e2e-" + time.Now().Format("150405.000000000") + "@example.com"
	t.Cleanup(func() {
		// Cascades sessions/identities/memberships; the org and its
		// workspaces are removed explicitly below once known.
		if _, err := pool.Exec(context.Background(), `DELETE FROM users WHERE email = $1`, strings.ToLower(email)); err != nil {
			t.Errorf("cleanup user: %v", err)
		}
	})

	do := func(method, path, token, workspace string, body string) (*http.Response, map[string]any) {
		t.Helper()
		var reader io.Reader
		if body != "" {
			reader = strings.NewReader(body)
		}
		req, err := http.NewRequest(method, server.URL+path, reader)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		if workspace != "" {
			req.Header.Set("X-Workspace-ID", workspace)
		}
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("%s %s: %v", method, path, err)
		}
		defer resp.Body.Close()
		payload := map[string]any{}
		raw, _ := io.ReadAll(resp.Body)
		if len(raw) > 0 && json.Unmarshal(raw, &payload) != nil {
			payload = map[string]any{"_raw": string(raw)}
		}
		return resp, payload
	}

	// Unauthenticated domain request is rejected.
	resp, _ := do(http.MethodGet, "/api/v1/agents", "", "", "")
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated GET /agents = %d, want 401", resp.StatusCode)
	}

	// Register bootstraps user + org and returns a usable session.
	resp, body := do(http.MethodPost, "/api/v1/auth/register", "", "",
		`{"email":"`+email+`","password":"super-secret-pw","name":"E2E User","organizationName":"E2E Org"}`)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("register = %d (%v), want 201", resp.StatusCode, body)
	}
	token, _ := body["token"].(string)
	if token == "" {
		t.Fatal("register response missing token")
	}
	if len(resp.Cookies()) == 0 || resp.Cookies()[0].Name != "cp_session" {
		t.Fatal("register must set the cp_session cookie")
	}

	// Me returns the org with the owner role.
	resp, body = do(http.MethodGet, "/api/v1/auth/me", token, "", "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("me = %d, want 200", resp.StatusCode)
	}
	orgs, _ := body["orgs"].([]any)
	if len(orgs) != 1 {
		t.Fatalf("orgs = %v, want exactly 1", body["orgs"])
	}
	org := orgs[0].(map[string]any)
	orgID, _ := org["id"].(string)
	if role := org["role"]; role != "owner" {
		t.Fatalf("role = %v, want owner", role)
	}
	t.Cleanup(func() {
		ctx := context.Background()
		if _, err := pool.Exec(ctx, `DELETE FROM workspaces WHERE organization_id = $1`, orgID); err != nil {
			t.Errorf("cleanup workspaces: %v", err)
		}
		if _, err := pool.Exec(ctx, `DELETE FROM organizations WHERE id = $1`, orgID); err != nil {
			t.Errorf("cleanup org: %v", err)
		}
	})

	// The default workspace belongs to another org: 403.
	resp, _ = do(http.MethodGet, "/api/v1/agents", token, "default", "")
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("foreign workspace = %d, want 403", resp.StatusCode)
	}

	// Create a workspace in the own org, then domain access works.
	resp, body = do(http.MethodPost, "/api/v1/organizations/"+orgID+"/workspaces", token, "", `{"name":"E2E WS"}`)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create workspace = %d (%v), want 201", resp.StatusCode, body)
	}
	wsID, _ := body["id"].(string)

	resp, _ = do(http.MethodGet, "/api/v1/agents", token, wsID, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /agents in own workspace = %d, want 200", resp.StatusCode)
	}

	// Logout revokes the session.
	resp, _ = do(http.MethodPost, "/api/v1/auth/logout", token, "", "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("logout = %d, want 200", resp.StatusCode)
	}
	resp, _ = do(http.MethodGet, "/api/v1/agents", token, wsID, "")
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("revoked token = %d, want 401", resp.StatusCode)
	}
}
