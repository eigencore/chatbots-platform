package toolexec

import (
	"context"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Templates are the declarative-HTTP substitution language from
// docs/tools-redesign.md §2: `{{args.<dot.path>}}` reads the tool-call
// arguments, `{{secrets.<NAME>}}` resolves through the SecretResolver at
// execution time. Secret values never appear in stored config.
var placeholderPattern = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.\-]+)\s*\}\}`)

type templateContext struct {
	args    map[string]any
	secrets SecretResolver
	// resolved collects secret values used during expansion so callers can
	// scrub them from anything that gets persisted or logged.
	resolved []string
}

// expandString substitutes every placeholder in s. A string consisting of
// exactly one `{{args...}}` placeholder returns the referenced value with its
// JSON type preserved; any other shape returns a string.
func (tc *templateContext) expandString(ctx context.Context, s string) (any, error) {
	trimmed := strings.TrimSpace(s)
	if match := placeholderPattern.FindStringSubmatch(trimmed); match != nil && match[0] == trimmed {
		return tc.lookup(ctx, match[1])
	}

	var buildErr error
	out := placeholderPattern.ReplaceAllStringFunc(s, func(raw string) string {
		key := placeholderPattern.FindStringSubmatch(raw)[1]
		value, err := tc.lookup(ctx, key)
		if err != nil {
			buildErr = err
			return ""
		}
		return stringify(value)
	})
	if buildErr != nil {
		return nil, buildErr
	}
	return out, nil
}

// expandValue walks any JSON value and expands every string in it.
func (tc *templateContext) expandValue(ctx context.Context, value any) (any, error) {
	switch v := value.(type) {
	case string:
		return tc.expandString(ctx, v)
	case map[string]any:
		out := make(map[string]any, len(v))
		for key, item := range v {
			expanded, err := tc.expandValue(ctx, item)
			if err != nil {
				return nil, err
			}
			out[key] = expanded
		}
		return out, nil
	case []any:
		out := make([]any, len(v))
		for i, item := range v {
			expanded, err := tc.expandValue(ctx, item)
			if err != nil {
				return nil, err
			}
			out[i] = expanded
		}
		return out, nil
	default:
		return value, nil
	}
}

func (tc *templateContext) lookup(ctx context.Context, key string) (any, error) {
	parts := strings.Split(key, ".")
	switch parts[0] {
	case "args":
		if len(parts) < 2 {
			return nil, fmt.Errorf("template: %q must reference a field, e.g. args.order_id", key)
		}
		value, ok := digPath(tc.args, parts[1:])
		if !ok {
			return nil, fmt.Errorf("template: argument %q is not present", strings.Join(parts[1:], "."))
		}
		return value, nil
	case "secrets":
		if len(parts) != 2 {
			return nil, fmt.Errorf("template: %q must be secrets.<NAME>", key)
		}
		if tc.secrets == nil {
			return nil, fmt.Errorf("template: no secret resolver configured for %q", key)
		}
		value, err := tc.secrets.Resolve(ctx, parts[1])
		if err != nil {
			return nil, fmt.Errorf("template: resolve secret %q: %w", parts[1], err)
		}
		tc.resolved = append(tc.resolved, value)
		return value, nil
	default:
		return nil, fmt.Errorf("template: unknown namespace %q (want args or secrets)", parts[0])
	}
}

func digPath(root map[string]any, path []string) (any, bool) {
	var current any = root
	for _, part := range path {
		obj, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		current, ok = obj[part]
		if !ok {
			return nil, false
		}
	}
	return current, true
}

func stringify(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(v)
	case nil:
		return ""
	default:
		return fmt.Sprintf("%v", v)
	}
}
