package toolexec

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestEvalExpression(t *testing.T) {
	tests := []struct {
		name    string
		src     string
		globals map[string]any
		want    any
		wantErr string
	}{
		{
			name:    "arithmetic",
			src:     "1 + 2",
			want:    float64(3),
			globals: map[string]any{},
		},
		{
			name:    "reads globals",
			src:     "args.total * 2",
			globals: map[string]any{"args": map[string]any{"total": float64(21)}},
			want:    float64(42),
		},
		{
			name:    "object mapping",
			src:     `({id: response.data.id, ok: true})`,
			globals: map[string]any{"response": map[string]any{"data": map[string]any{"id": "x1"}}},
			want:    map[string]any{"id": "x1", "ok": true},
		},
		{
			name:    "no fetch available",
			src:     "typeof fetch",
			globals: map[string]any{},
			want:    "undefined",
		},
		{
			name:    "no process or require",
			src:     "typeof process + '/' + typeof require",
			globals: map[string]any{},
			want:    "undefined/undefined",
		},
		{
			name:    "infinite loop interrupted",
			src:     "(function(){ while(true){} })()",
			globals: map[string]any{},
			wantErr: "timed out",
		},
		{
			name:    "syntax error",
			src:     "this is not js",
			globals: map[string]any{},
			wantErr: "expression",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			start := time.Now()
			got, err := EvalExpression(context.Background(), tt.src, tt.globals, 100*time.Millisecond)
			if tt.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("EvalExpression() error = %v, want containing %q", err, tt.wantErr)
				}
				if time.Since(start) > 2*time.Second {
					t.Fatalf("interrupt took %v, cap not enforced", time.Since(start))
				}
				return
			}
			if err != nil {
				t.Fatalf("EvalExpression() error = %v", err)
			}
			switch want := tt.want.(type) {
			case map[string]any:
				gotMap, ok := got.(map[string]any)
				if !ok {
					t.Fatalf("result = %#v, want map", got)
				}
				for key, value := range want {
					if gotMap[key] != value {
						t.Fatalf("result[%q] = %#v, want %#v", key, gotMap[key], value)
					}
				}
			default:
				if got != tt.want {
					t.Fatalf("result = %#v, want %#v", got, tt.want)
				}
			}
		})
	}
}

func TestEvalExpressionResultSizeCap(t *testing.T) {
	_, err := EvalExpression(context.Background(), `"x".repeat(2 * 1024 * 1024)`, map[string]any{}, time.Second)
	if err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("error = %v, want result size cap", err)
	}
}
