package toolexec

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/dop251/goja"
)

// Expression evaluation per docs/tools-redesign.md §3: pure JS snippets on a
// fresh goja runtime. A fresh runtime exposes only ECMAScript builtins — no
// fetch, fs, timers, process, or module system — so the escape surface is the
// interpreter itself, not an I/O API. Resource caps: a hard wall-clock
// interrupt, a bounded call stack, and a cap on the serialized result size
// (goja has no per-runtime heap limit; the time cap bounds allocation runway).
const (
	defaultExprTimeout    = 200 * time.Millisecond
	maxExprTimeout        = 2 * time.Second
	maxExprCallStackDepth = 256
	maxExprResultBytes    = 1 << 20 // 1 MiB
)

var errExprInterrupted = errors.New("expression timed out")

// EvalExpression evaluates a pure JS expression with the given globals bound
// and returns its JSON-serializable result.
func EvalExpression(ctx context.Context, src string, globals map[string]any, timeout time.Duration) (any, error) {
	if timeout <= 0 {
		timeout = defaultExprTimeout
	}
	if timeout > maxExprTimeout {
		timeout = maxExprTimeout
	}

	vm := goja.New()
	vm.SetMaxCallStackSize(maxExprCallStackDepth)
	for name, value := range globals {
		if err := vm.Set(name, value); err != nil {
			return nil, fmt.Errorf("expression: bind %q: %w", name, err)
		}
	}

	timer := time.AfterFunc(timeout, func() { vm.Interrupt(errExprInterrupted) })
	defer timer.Stop()
	if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) < timeout {
		// Respect the caller's context if it is tighter than our cap.
		timer.Reset(time.Until(deadline))
	}

	value, err := vm.RunString("(" + src + "\n)")
	if err != nil {
		var interrupted *goja.InterruptedError
		if errors.As(err, &interrupted) {
			return nil, fmt.Errorf("expression: %w", errExprInterrupted)
		}
		return nil, fmt.Errorf("expression: %w", err)
	}

	exported := value.Export()
	serialized, err := json.Marshal(exported)
	if err != nil {
		return nil, fmt.Errorf("expression: result is not JSON-serializable: %w", err)
	}
	if len(serialized) > maxExprResultBytes {
		return nil, fmt.Errorf("expression: result exceeds %d bytes", maxExprResultBytes)
	}

	// Round-trip so callers always see plain JSON types (map/slice/float64),
	// never goja-specific values.
	var result any
	if err := json.Unmarshal(serialized, &result); err != nil {
		return nil, fmt.Errorf("expression: %w", err)
	}
	return result, nil
}
