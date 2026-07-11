package toolexec

import (
	"context"
	"testing"
)

func TestExpandString(t *testing.T) {
	args := map[string]any{
		"orderId": "ord_123",
		"limit":   float64(25),
		"nested":  map[string]any{"flag": true},
	}
	secrets := StaticResolver{"API_KEY": "sk-secret"}

	tests := []struct {
		name    string
		input   string
		want    any
		wantErr bool
	}{
		{name: "interpolation", input: "orders/{{args.orderId}}/items", want: "orders/ord_123/items"},
		{name: "sole placeholder preserves type", input: "{{args.limit}}", want: float64(25)},
		{name: "sole placeholder with spaces", input: "{{ args.limit }}", want: float64(25)},
		{name: "nested path", input: "{{args.nested.flag}}", want: true},
		{name: "number interpolated as string", input: "limit={{args.limit}}", want: "limit=25"},
		{name: "secret", input: "Bearer {{secrets.API_KEY}}", want: "Bearer sk-secret"},
		{name: "missing arg", input: "{{args.nope}}", wantErr: true},
		{name: "unknown namespace", input: "{{env.HOME}}", wantErr: true},
		{name: "unknown secret", input: "{{secrets.NOPE}}", wantErr: true},
		{name: "bare args", input: "{{args}}", wantErr: true},
		{name: "no placeholders", input: "plain", want: "plain"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tc := &templateContext{args: args, secrets: secrets}
			got, err := tc.expandString(context.Background(), tt.input)
			if (err != nil) != tt.wantErr {
				t.Fatalf("expandString(%q) error = %v, wantErr %v", tt.input, err, tt.wantErr)
			}
			if err == nil && got != tt.want {
				t.Fatalf("expandString(%q) = %#v, want %#v", tt.input, got, tt.want)
			}
		})
	}
}

func TestExpandStringTracksResolvedSecrets(t *testing.T) {
	tc := &templateContext{args: map[string]any{}, secrets: StaticResolver{"KEY": "hunter2"}}
	if _, err := tc.expandString(context.Background(), "{{secrets.KEY}}"); err != nil {
		t.Fatalf("expandString error = %v", err)
	}
	if len(tc.resolved) != 1 || tc.resolved[0] != "hunter2" {
		t.Fatalf("resolved = %v, want [hunter2]", tc.resolved)
	}
}

func TestExpandValueWalksStructures(t *testing.T) {
	tc := &templateContext{args: map[string]any{"name": "Ana"}, secrets: nil}
	input := map[string]any{
		"customer": "{{args.name}}",
		"items":    []any{"{{args.name}}", float64(2)},
		"static":   float64(1),
	}
	got, err := tc.expandValue(context.Background(), input)
	if err != nil {
		t.Fatalf("expandValue error = %v", err)
	}
	obj := got.(map[string]any)
	if obj["customer"] != "Ana" {
		t.Fatalf("customer = %v", obj["customer"])
	}
	if obj["items"].([]any)[0] != "Ana" {
		t.Fatalf("items[0] = %v", obj["items"].([]any)[0])
	}
}
