package toolexec

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"

	"github.com/aleon/chatbots-platform/backend/internal/id"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Native tools per docs/tools-redesign.md §4: code declares, the database
// reflects, one direction only. Implementations register here; SyncCatalog
// upserts them into the catalog with visibility='platform' at boot.

type NativeDefinition struct {
	Slug         string
	Name         string
	Description  string
	InputSchema  json.RawMessage
	OutputSchema json.RawMessage
}

type NativeTool interface {
	Definition() NativeDefinition
	Execute(ctx context.Context, workspaceID string, args map[string]any) (any, error)
}

type Registry struct {
	tools map[string]NativeTool
	order []string
}

func NewRegistry() *Registry {
	return &Registry{tools: map[string]NativeTool{}}
}

func (r *Registry) Register(tool NativeTool) error {
	def := tool.Definition()
	if def.Slug == "" {
		return fmt.Errorf("native tool has empty slug")
	}
	if _, exists := r.tools[def.Slug]; exists {
		return fmt.Errorf("native tool %q registered twice", def.Slug)
	}
	r.tools[def.Slug] = tool
	r.order = append(r.order, def.Slug)
	return nil
}

func (r *Registry) Get(slug string) (NativeTool, bool) {
	tool, ok := r.tools[slug]
	return tool, ok
}

type SyncResult struct {
	Created     int
	NewVersions int
	Unchanged   int
}

// SyncCatalog idempotently upserts every registered native tool into the
// catalog (visibility='platform', invocation_type='internal'). A schema
// change in code produces a new version row; an unchanged tool is a no-op, so
// the catalog can never drift from the registry.
func SyncCatalog(ctx context.Context, pool *pgxpool.Pool, registry *Registry) (SyncResult, error) {
	var result SyncResult
	for _, slug := range registry.order {
		def := registry.tools[slug].Definition()
		created, newVersion, err := syncOne(ctx, pool, def)
		if err != nil {
			return result, fmt.Errorf("sync native tool %q: %w", slug, err)
		}
		switch {
		case created:
			result.Created++
		case newVersion:
			result.NewVersions++
		default:
			result.Unchanged++
		}
	}
	return result, nil
}

func syncOne(ctx context.Context, pool *pgxpool.Pool, def NativeDefinition) (created bool, newVersion bool, err error) {
	inputSchema := defaultRawJSON(def.InputSchema)
	outputSchema := defaultRawJSON(def.OutputSchema)

	tx, err := pool.Begin(ctx)
	if err != nil {
		return false, false, err
	}
	defer tx.Rollback(ctx)

	var toolID string
	err = tx.QueryRow(ctx, `SELECT id FROM tools WHERE visibility='platform' AND slug=$1`, def.Slug).Scan(&toolID)
	switch {
	case err == nil:
	case isNoRows(err):
		toolID, err = id.New("tool")
		if err != nil {
			return false, false, err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO tools (id, workspace_id, slug, name, description, status, visibility, owner, tags)
			VALUES ($1, NULL, $2, $3, $4, 'enabled', 'platform', 'platform', '{}')
		`, toolID, def.Slug, def.Name, def.Description)
		if err != nil {
			return false, false, err
		}
		created = true
	default:
		return false, false, err
	}

	if !created {
		// Keep display metadata in sync with code.
		_, err = tx.Exec(ctx, `UPDATE tools SET name=$1, description=$2, updated_at=NOW() WHERE id=$3 AND (name <> $1 OR description <> $2)`, def.Name, def.Description, toolID)
		if err != nil {
			return false, false, err
		}

		var latestInput, latestOutput json.RawMessage
		err = tx.QueryRow(ctx, `
			SELECT input_schema_json, output_schema_json FROM tool_versions
			WHERE tool_id=$1 ORDER BY version DESC LIMIT 1
		`, toolID).Scan(&latestInput, &latestOutput)
		if err != nil && !isNoRows(err) {
			return false, false, err
		}
		if err == nil && jsonEqual(latestInput, inputSchema) && jsonEqual(latestOutput, outputSchema) {
			return false, false, tx.Commit(ctx)
		}
	}

	versionID, err := id.New("toolver")
	if err != nil {
		return created, false, err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO tool_versions (id, tool_id, version, input_schema_json, output_schema_json, invocation_type, invocation_config_json, auth_mode, published_at)
		SELECT $1, $2, COALESCE(MAX(version), 0) + 1, $3, $4, 'internal', '{}'::jsonb, 'none', NOW()
		FROM tool_versions WHERE tool_id = $2
	`, versionID, toolID, inputSchema, outputSchema)
	if err != nil {
		return created, false, err
	}
	return created, !created, tx.Commit(ctx)
}

func jsonEqual(a, b json.RawMessage) bool {
	var av, bv any
	if err := json.Unmarshal(a, &av); err != nil {
		return false
	}
	if err := json.Unmarshal(b, &bv); err != nil {
		return false
	}
	return reflect.DeepEqual(av, bv)
}

func defaultRawJSON(value json.RawMessage) json.RawMessage {
	if len(value) == 0 || !json.Valid(value) {
		return json.RawMessage(`{}`)
	}
	return value
}

func isNoRows(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}
