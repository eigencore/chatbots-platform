package agents

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/aleon/chatbots-platform/backend/internal/testdb"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/aleon/chatbots-platform/backend/internal/tools"
	"github.com/jackc/pgx/v5/pgxpool"
)

type capabilityFixture struct {
	repo    Repository
	agent   Agent
	tool    tools.Tool
	kbID    string
	mcpID   string
	version string // agent_versions.id of version 1
}

func newCapabilityFixture(t *testing.T, pool *pgxpool.Pool, ws string) capabilityFixture {
	t.Helper()
	ctx := context.Background()

	repo := NewRepository(pool)
	agent, err := repo.Create(ctx, ws, CreateAgentRequest{Name: "Cap Agent"})
	if err != nil {
		t.Fatalf("create agent: %v", err)
	}

	toolReq := tools.CreateToolRequest{Name: "Cap Tool", Slug: "cap-tool"}
	toolReq.Version.InvocationType = "expression"
	toolReq.Version.InvocationConfigJSON = []byte(`{"expression":"1"}`)
	tool, err := tools.NewRepository(pool).Create(ctx, ws, toolReq)
	if err != nil {
		t.Fatalf("create tool: %v", err)
	}

	kb, err := knowledgebases.NewRepository(pool).Create(ctx, ws, knowledgebases.UpsertKnowledgeBaseRequest{Name: "Cap KB"})
	if err != nil {
		t.Fatalf("create kb: %v", err)
	}

	mcpID := "mcp-" + ws
	if _, err := pool.Exec(ctx, `
		INSERT INTO mcp_servers (id, workspace_id, slug, name, endpoint)
		VALUES ($1, $2, 'cap-mcp', 'Cap MCP', 'https://example.com/mcp')
	`, mcpID, ws); err != nil {
		t.Fatalf("create mcp server: %v", err)
	}

	versionID, err := repo.VersionID(ctx, ws, agent.ID, 1)
	if err != nil {
		t.Fatalf("resolve version id: %v", err)
	}
	return capabilityFixture{repo: repo, agent: agent, tool: tool, kbID: kb.ID, mcpID: mcpID, version: versionID}
}

func TestReplaceCapabilities(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	fx := newCapabilityFixture(t, pool, ws)
	ctx := context.Background()

	t.Run("replaces the full list", func(t *testing.T) {
		caps, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "tool", CapabilityID: fx.tool.ID},
			{CapabilityType: "knowledge_base", CapabilityID: fx.kbID},
			{CapabilityType: "mcp_server", CapabilityID: fx.mcpID},
		})
		if err != nil {
			t.Fatalf("ReplaceCapabilities: %v", err)
		}
		if len(caps) != 3 {
			t.Fatalf("capabilities = %d, want 3", len(caps))
		}
		for _, c := range caps {
			if !c.Enabled {
				t.Fatalf("capability %s not enabled by default", c.CapabilityID)
			}
			if string(c.ConfigJSON) != "{}" {
				t.Fatalf("configJson = %s, want {}", c.ConfigJSON)
			}
		}

		// Second PUT with a subset removes the rest.
		caps, err = fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "tool", CapabilityID: fx.tool.ID, CapabilityVersionID: &fx.tool.LatestVersion.ID},
		})
		if err != nil {
			t.Fatalf("second ReplaceCapabilities: %v", err)
		}
		if len(caps) != 1 || caps[0].CapabilityType != "tool" {
			t.Fatalf("capabilities after replace = %+v, want the single tool", caps)
		}
		if caps[0].CapabilityVersionID == nil || *caps[0].CapabilityVersionID != fx.tool.LatestVersion.ID {
			t.Fatalf("pinned version = %v, want %s", caps[0].CapabilityVersionID, fx.tool.LatestVersion.ID)
		}
	})

	t.Run("empty list clears capabilities", func(t *testing.T) {
		caps, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, nil)
		if err != nil {
			t.Fatalf("ReplaceCapabilities(nil): %v", err)
		}
		if len(caps) != 0 {
			t.Fatalf("capabilities = %d, want 0", len(caps))
		}
	})

	t.Run("non-executable types are rejected", func(t *testing.T) {
		for _, capType := range []string{"skill", "subagent", "ocr_extractor"} {
			_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
				{CapabilityType: capType, CapabilityID: "whatever"},
			})
			if !errors.Is(err, ErrCapabilityNotExecutable) {
				t.Fatalf("%s: error = %v, want ErrCapabilityNotExecutable", capType, err)
			}
		}
	})

	t.Run("invalid entries are rejected", func(t *testing.T) {
		tests := []struct {
			name string
			req  CapabilityRequest
		}{
			{"unknown type", CapabilityRequest{CapabilityType: "planner", CapabilityID: "x"}},
			{"missing id", CapabilityRequest{CapabilityType: "tool"}},
			{"unknown tool", CapabilityRequest{CapabilityType: "tool", CapabilityID: "tool_missing"}},
			{"unknown kb", CapabilityRequest{CapabilityType: "knowledge_base", CapabilityID: "kb_missing"}},
			{"unknown mcp", CapabilityRequest{CapabilityType: "mcp_server", CapabilityID: "mcp_missing"}},
			{"kb with version pin", CapabilityRequest{CapabilityType: "knowledge_base", CapabilityID: fx.kbID, CapabilityVersionID: &fx.version}},
			{"tool version of another tool", CapabilityRequest{CapabilityType: "tool", CapabilityID: fx.tool.ID, CapabilityVersionID: &fx.version}},
			{"invalid configJson", CapabilityRequest{CapabilityType: "tool", CapabilityID: fx.tool.ID, ConfigJSON: []byte(`{not json`)}},
		}
		for _, tt := range tests {
			t.Run(tt.name, func(t *testing.T) {
				_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{tt.req})
				if !errors.Is(err, ErrCapabilityInvalid) {
					t.Fatalf("error = %v, want ErrCapabilityInvalid", err)
				}
			})
		}
	})

	t.Run("duplicates are rejected", func(t *testing.T) {
		_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "tool", CapabilityID: fx.tool.ID},
			{CapabilityType: "tool", CapabilityID: fx.tool.ID},
		})
		if !errors.Is(err, ErrCapabilityInvalid) {
			t.Fatalf("error = %v, want ErrCapabilityInvalid for duplicates", err)
		}
	})

	t.Run("cross-workspace references are rejected", func(t *testing.T) {
		otherWS := testdb.NewWorkspace(t, pool)
		other := newCapabilityFixture(t, pool, otherWS)
		_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "knowledge_base", CapabilityID: other.kbID},
		})
		if !errors.Is(err, ErrCapabilityInvalid) {
			t.Fatalf("error = %v, want ErrCapabilityInvalid for cross-workspace kb", err)
		}
	})

	t.Run("failed validation leaves the previous list intact", func(t *testing.T) {
		if _, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "tool", CapabilityID: fx.tool.ID},
		}); err != nil {
			t.Fatalf("seed list: %v", err)
		}
		_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
			{CapabilityType: "tool", CapabilityID: "tool_missing"},
		})
		if err == nil {
			t.Fatal("expected validation error")
		}
		caps, err := fx.repo.ListCapabilities(ctx, fx.version)
		if err != nil {
			t.Fatalf("ListCapabilities: %v", err)
		}
		if len(caps) != 1 {
			t.Fatalf("capabilities = %d, want the previous list untouched", len(caps))
		}
	})
}

func TestVersionID(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	fx := newCapabilityFixture(t, pool, ws)
	ctx := context.Background()

	if _, err := fx.repo.VersionID(ctx, ws, fx.agent.ID, 99); !IsNotFound(err) {
		t.Fatalf("unknown version error = %v, want not-found", err)
	}
	if _, err := fx.repo.VersionID(ctx, "other-ws", fx.agent.ID, 1); !IsNotFound(err) {
		t.Fatalf("wrong workspace error = %v, want not-found", err)
	}
	versionID, err := fx.repo.VersionID(ctx, ws, fx.agent.ID, 1)
	if err != nil || versionID == "" {
		t.Fatalf("VersionID = (%q, %v), want the version id", versionID, err)
	}
}

// TestKBSearchNotAttachableAsTool: the platform kb.search native tool is
// scoped through knowledge_base capabilities; attaching it directly as a
// 'tool' capability must be rejected (422) or its KB restriction would not
// apply.
func TestKBSearchNotAttachableAsTool(t *testing.T) {
	pool := testdb.Pool(t)
	ws := testdb.NewWorkspace(t, pool)
	fx := newCapabilityFixture(t, pool, ws)
	ctx := context.Background()

	if _, err := toolexec.SyncCatalog(ctx, pool, nativetools.DefaultRegistry(pool, nil)); err != nil {
		t.Fatalf("sync native catalog: %v", err)
	}
	var kbSearchToolID string
	if err := pool.QueryRow(ctx, `
		SELECT id FROM tools WHERE visibility = 'platform' AND slug = $1
	`, nativetools.KBSearchSlug).Scan(&kbSearchToolID); err != nil {
		t.Fatalf("find platform kb.search: %v", err)
	}

	_, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
		{CapabilityType: "tool", CapabilityID: kbSearchToolID},
	})
	if !errors.Is(err, ErrCapabilityIndirect) {
		t.Fatalf("error = %v, want ErrCapabilityIndirect", err)
	}
	if err == nil || !strings.Contains(err.Error(), "knowledge_base capabilities") {
		t.Fatalf("error message = %v, want a pointer to knowledge_base capabilities", err)
	}

	// Other platform tools (none today, but the rule is slug-scoped) and
	// workspace tools remain attachable.
	if _, err := fx.repo.ReplaceCapabilities(ctx, ws, fx.version, []CapabilityRequest{
		{CapabilityType: "tool", CapabilityID: fx.tool.ID},
	}); err != nil {
		t.Fatalf("workspace tool must remain attachable: %v", err)
	}
}
