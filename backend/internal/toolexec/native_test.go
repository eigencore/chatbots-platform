package toolexec

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/aleon/chatbots-platform/backend/internal/testdb"
)

type fakeNativeTool struct {
	def    NativeDefinition
	result any
}

func (f fakeNativeTool) Definition() NativeDefinition { return f.def }
func (f fakeNativeTool) Execute(_ context.Context, _ string, _ map[string]any) (any, error) {
	return f.result, nil
}

func TestRegistryRejectsDuplicates(t *testing.T) {
	registry := NewRegistry()
	tool := fakeNativeTool{def: NativeDefinition{Slug: "kb-search", Name: "KB Search"}}
	if err := registry.Register(tool); err != nil {
		t.Fatalf("first Register() error = %v", err)
	}
	if err := registry.Register(tool); err == nil {
		t.Fatal("second Register() error = nil, want duplicate error")
	}
}

func TestSyncCatalog(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()

	slug := "test-native-" + t.Name()
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM tools WHERE visibility='platform' AND slug=$1`, slug)
	})

	schemaV1 := json.RawMessage(`{"type":"object","properties":{"q":{"type":"string"}}}`)
	registry := NewRegistry()
	if err := registry.Register(fakeNativeTool{def: NativeDefinition{Slug: slug, Name: "Test Native", InputSchema: schemaV1}}); err != nil {
		t.Fatalf("Register() error = %v", err)
	}

	first, err := SyncCatalog(ctx, pool, registry)
	if err != nil {
		t.Fatalf("first SyncCatalog() error = %v", err)
	}
	if first.Created != 1 {
		t.Fatalf("first sync = %+v, want 1 created", first)
	}

	second, err := SyncCatalog(ctx, pool, registry)
	if err != nil {
		t.Fatalf("second SyncCatalog() error = %v", err)
	}
	if second.Unchanged != 1 || second.Created != 0 || second.NewVersions != 0 {
		t.Fatalf("second sync = %+v, want 1 unchanged", second)
	}

	var versions int
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM tool_versions v JOIN tools tl ON tl.id=v.tool_id
		WHERE tl.slug=$1 AND tl.visibility='platform'
	`, slug).Scan(&versions); err != nil {
		t.Fatalf("count versions: %v", err)
	}
	if versions != 1 {
		t.Fatalf("versions after idempotent sync = %d, want 1", versions)
	}

	// A schema change in code must produce exactly one new version.
	schemaV2 := json.RawMessage(`{"type":"object","properties":{"q":{"type":"string"},"topK":{"type":"integer"}}}`)
	registryV2 := NewRegistry()
	if err := registryV2.Register(fakeNativeTool{def: NativeDefinition{Slug: slug, Name: "Test Native", InputSchema: schemaV2}}); err != nil {
		t.Fatalf("Register() error = %v", err)
	}
	third, err := SyncCatalog(ctx, pool, registryV2)
	if err != nil {
		t.Fatalf("third SyncCatalog() error = %v", err)
	}
	if third.NewVersions != 1 {
		t.Fatalf("third sync = %+v, want 1 new version", third)
	}
	if err := pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM tool_versions v JOIN tools tl ON tl.id=v.tool_id
		WHERE tl.slug=$1 AND tl.visibility='platform'
	`, slug).Scan(&versions); err != nil {
		t.Fatalf("count versions: %v", err)
	}
	if versions != 2 {
		t.Fatalf("versions after schema change = %d, want 2", versions)
	}
}
