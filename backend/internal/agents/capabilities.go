package agents

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/apijson"
	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/aleon/chatbots-platform/backend/internal/nativetools"
	"github.com/jackc/pgx/v5"
)

// Capabilities of an agent version (agent_capabilities, migration 000001):
// what an agent can use at runtime — tools, knowledge bases, MCP servers.
// The schema also models skill/subagent/ocr_extractor, but those have no
// runtime yet: the API rejects them with 422 until one exists
// (docs/DECISIONS-PENDING.md "Capabilities modeladas sin runtime").

var (
	// ErrCapabilityInvalid maps to 400: the entry references something that
	// does not exist in this workspace or is malformed.
	ErrCapabilityInvalid = errors.New("invalid capability")
	// ErrCapabilityNotExecutable maps to 422: the type is modeled in the
	// schema but has no runtime yet.
	ErrCapabilityNotExecutable = errors.New("capability type is not executable yet")
	// ErrCapabilityIndirect maps to 422: the referenced native tool is
	// attached through another capability type, never directly as a tool.
	ErrCapabilityIndirect = errors.New("capability is attached via another capability type")
)

type AgentCapability struct {
	ID                  string          `json:"id"`
	AgentVersionID      string          `json:"agentVersionId"`
	CapabilityType      string          `json:"capabilityType"`
	CapabilityID        string          `json:"capabilityId"`
	CapabilityVersionID *string         `json:"capabilityVersionId"`
	Enabled             bool            `json:"enabled"`
	ConfigJSON          json.RawMessage `json:"configJson"`
	CreatedAt           time.Time       `json:"createdAt"`
}

// CapabilityRequest is one entry of the PUT body (full-replacement list).
type CapabilityRequest struct {
	CapabilityType      string          `json:"capabilityType"`
	CapabilityID        string          `json:"capabilityId"`
	CapabilityVersionID *string         `json:"capabilityVersionId"`
	Enabled             *bool           `json:"enabled"`    // default true
	ConfigJSON          json.RawMessage `json:"configJson"` // default {}
}

// VersionID resolves an agent version number to its agent_versions.id,
// scoped to the workspace. Reports pgx.ErrNoRows (IsNotFound) when the agent
// or the version does not exist (or the agent is archived).
func (r Repository) VersionID(ctx context.Context, workspaceID, agentID string, version int) (string, error) {
	var versionID string
	err := r.pool.QueryRow(ctx, `
		SELECT v.id
		FROM agent_versions v
		JOIN agents a ON a.id = v.agent_id
		WHERE a.workspace_id = $1 AND a.id = $2 AND a.status <> 'archived' AND v.version = $3
	`, workspaceID, agentID, version).Scan(&versionID)
	return versionID, err
}

func (r Repository) ListCapabilities(ctx context.Context, agentVersionID string) ([]AgentCapability, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, agent_version_id, capability_type, capability_id, capability_version_id,
			enabled, config_json, created_at
		FROM agent_capabilities
		WHERE agent_version_id = $1
		ORDER BY capability_type, capability_id
	`, agentVersionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	capabilities := make([]AgentCapability, 0)
	for rows.Next() {
		var c AgentCapability
		if err := rows.Scan(&c.ID, &c.AgentVersionID, &c.CapabilityType, &c.CapabilityID,
			&c.CapabilityVersionID, &c.Enabled, &c.ConfigJSON, &c.CreatedAt); err != nil {
			return nil, err
		}
		capabilities = append(capabilities, c)
	}
	return capabilities, rows.Err()
}

// ReplaceCapabilities validates every entry, then swaps the version's
// capability list atomically (full replacement — see DECISIONS-PENDING for
// the PUT-vs-PATCH decision). Validation runs on per-statement pool calls
// before the write transaction; the transaction itself does no external work.
func (r Repository) ReplaceCapabilities(ctx context.Context, workspaceID, agentVersionID string,
	reqs []CapabilityRequest) ([]AgentCapability, error) {

	seen := map[string]bool{}
	for i := range reqs {
		if err := r.validateCapability(ctx, workspaceID, reqs[i]); err != nil {
			return nil, fmt.Errorf("capabilities[%d]: %w", i, err)
		}
		key := reqs[i].CapabilityType + ":" + reqs[i].CapabilityID
		if seen[key] {
			return nil, fmt.Errorf("capabilities[%d]: %w: duplicate %s %q",
				i, ErrCapabilityInvalid, reqs[i].CapabilityType, reqs[i].CapabilityID)
		}
		seen[key] = true
	}

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `DELETE FROM agent_capabilities WHERE agent_version_id = $1`, agentVersionID); err != nil {
		return nil, err
	}
	for _, req := range reqs {
		capID, err := id.New("cap")
		if err != nil {
			return nil, err
		}
		enabled := true
		if req.Enabled != nil {
			enabled = *req.Enabled
		}
		config := req.ConfigJSON
		if len(config) == 0 {
			config = json.RawMessage(`{}`)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO agent_capabilities (id, agent_version_id, capability_type, capability_id,
				capability_version_id, enabled, config_json)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
		`, capID, agentVersionID, req.CapabilityType, req.CapabilityID,
			req.CapabilityVersionID, enabled, config); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.ListCapabilities(ctx, agentVersionID)
}

// validateCapability checks the entry against its own domain, always scoped
// to the workspace (platform-visible tools are the one deliberate exception).
func (r Repository) validateCapability(ctx context.Context, workspaceID string, req CapabilityRequest) error {
	if req.CapabilityID == "" {
		return fmt.Errorf("%w: capabilityId is required", ErrCapabilityInvalid)
	}
	// Explicit rejection instead of silent coercion to {} (repo rule: no
	// silent failures). Empty means "default {}"; present means valid JSON.
	if len(req.ConfigJSON) > 0 && !json.Valid(req.ConfigJSON) {
		return fmt.Errorf("%w: configJson must be valid JSON", ErrCapabilityInvalid)
	}
	switch req.CapabilityType {
	case "tool":
		return r.validateToolCapability(ctx, workspaceID, req)
	case "knowledge_base":
		if req.CapabilityVersionID != nil {
			return fmt.Errorf("%w: knowledge bases are not versioned; capabilityVersionId must be null", ErrCapabilityInvalid)
		}
		return r.validateExists(ctx, `
			SELECT EXISTS (SELECT 1 FROM knowledge_bases WHERE id = $1 AND workspace_id = $2 AND status <> 'archived')
		`, req.CapabilityID, workspaceID, "knowledge base")
	case "mcp_server":
		if req.CapabilityVersionID != nil {
			return fmt.Errorf("%w: mcp servers are not versioned; capabilityVersionId must be null", ErrCapabilityInvalid)
		}
		return r.validateExists(ctx, `
			SELECT EXISTS (SELECT 1 FROM mcp_servers WHERE id = $1 AND workspace_id = $2)
		`, req.CapabilityID, workspaceID, "mcp server")
	case "skill", "subagent", "ocr_extractor":
		return fmt.Errorf("%w: %q is modeled but not executable yet", ErrCapabilityNotExecutable, req.CapabilityType)
	default:
		return fmt.Errorf("%w: unknown capabilityType %q", ErrCapabilityInvalid, req.CapabilityType)
	}
}

func (r Repository) validateToolCapability(ctx context.Context, workspaceID string, req CapabilityRequest) error {
	// Workspace tools plus the platform catalog (native tools synced at boot).
	var slug, visibility string
	err := r.pool.QueryRow(ctx, `
		SELECT slug, visibility FROM tools
		WHERE id = $1 AND status <> 'archived' AND (workspace_id = $2 OR visibility = 'platform')
	`, req.CapabilityID, workspaceID).Scan(&slug, &visibility)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("%w: tool %q not found in this workspace", ErrCapabilityInvalid, req.CapabilityID)
	}
	if err != nil {
		return err
	}
	// Native tools whose access is scoped by another capability type must not
	// be attached directly: it would expose them without their scope (e.g.
	// kb.search without an allowed-KB list).
	if visibility == "platform" {
		if via, indirect := nativetools.AttachedVia(slug); indirect {
			return fmt.Errorf("%w: %q is attached via %s capabilities, not as a tool",
				ErrCapabilityIndirect, slug, via)
		}
	}
	if req.CapabilityVersionID == nil {
		return nil
	}
	var exists bool
	err = r.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM tool_versions WHERE id = $1 AND tool_id = $2)
	`, *req.CapabilityVersionID, req.CapabilityID).Scan(&exists)
	if err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("%w: tool version %q does not belong to tool %q",
			ErrCapabilityInvalid, *req.CapabilityVersionID, req.CapabilityID)
	}
	return nil
}

func (r Repository) validateExists(ctx context.Context, query, capabilityID, workspaceID, label string) error {
	var exists bool
	if err := r.pool.QueryRow(ctx, query, capabilityID, workspaceID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("%w: %s %q not found in this workspace", ErrCapabilityInvalid, label, capabilityID)
	}
	return nil
}

// --- HTTP handlers ---

// resolveVersion parses {version} and maps it to the agent_versions.id,
// writing the error response itself when resolution fails.
func (h Handler) resolveVersion(w http.ResponseWriter, r *http.Request) (agentVersionID string, ok bool) {
	version, err := strconv.Atoi(r.PathValue("version"))
	if err != nil || version < 1 {
		apijson.Error(w, http.StatusBadRequest, "version must be a positive integer")
		return "", false
	}
	agentVersionID, err = NewRepository(h.pool).VersionID(r.Context(), h.workspaceID(r), r.PathValue("id"), version)
	if err != nil {
		if IsNotFound(err) {
			apijson.Error(w, http.StatusNotFound, "agent version not found")
			return "", false
		}
		slog.Error("failed to resolve agent version", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to resolve agent version")
		return "", false
	}
	return agentVersionID, true
}

func (h Handler) ListCapabilities(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	agentVersionID, ok := h.resolveVersion(w, r)
	if !ok {
		return
	}
	capabilities, err := NewRepository(h.pool).ListCapabilities(r.Context(), agentVersionID)
	if err != nil {
		slog.Error("failed to list agent capabilities", "error", err)
		apijson.Error(w, http.StatusInternalServerError, "failed to list agent capabilities")
		return
	}
	apijson.Write(w, http.StatusOK, capabilities)
}

func (h Handler) ReplaceCapabilities(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil {
		apijson.StorageUnavailable(w)
		return
	}
	var reqs []CapabilityRequest
	if err := apijson.Decode(r, &reqs); err != nil {
		apijson.Error(w, http.StatusBadRequest, "invalid JSON body: expected an array of capabilities")
		return
	}
	agentVersionID, ok := h.resolveVersion(w, r)
	if !ok {
		return
	}

	capabilities, err := NewRepository(h.pool).ReplaceCapabilities(r.Context(), h.workspaceID(r), agentVersionID, reqs)
	if err != nil {
		switch {
		case errors.Is(err, ErrCapabilityNotExecutable), errors.Is(err, ErrCapabilityIndirect):
			apijson.Error(w, http.StatusUnprocessableEntity, err.Error())
		case errors.Is(err, ErrCapabilityInvalid):
			apijson.Error(w, http.StatusBadRequest, err.Error())
		default:
			slog.Error("failed to replace agent capabilities", "error", err)
			apijson.Error(w, http.StatusInternalServerError, "failed to replace agent capabilities")
		}
		return
	}

	agent, err := NewRepository(h.pool).Get(r.Context(), h.workspaceID(r), r.PathValue("id"))
	agentName := r.PathValue("id")
	if err == nil {
		agentName = agent.Name
	}
	payload, _ := json.Marshal(map[string]any{
		"agentVersionId": agentVersionID,
		"capabilities":   len(capabilities),
	})
	h.auditWithPayload(r, "updated", r.PathValue("id"), agentName, payload)

	apijson.Write(w, http.StatusOK, capabilities)
}
