package prompts

import (
	"context"
	"fmt"
	"sync"
	"testing"
)

func TestCommitPromptSerializesConcurrentWritesPerWorkspace(t *testing.T) {
	mirror := NewGitMirror(t.TempDir())
	actor := Actor{ID: "test", Email: "test@example.com"}

	const writers = 8
	var wg sync.WaitGroup
	errs := make(chan error, writers)

	for i := 0; i < writers; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			prompt := Prompt{
				WorkspaceID: "ws-concurrency",
				Slug:        fmt.Sprintf("prompt-%d", n),
				Folder:      "general",
				EditorMode:  "markdown",
				Template:    fmt.Sprintf("template body %d", n),
				Version:     "v1",
			}
			if _, _, err := mirror.CommitPrompt(context.Background(), prompt, "created", actor); err != nil {
				errs <- fmt.Errorf("writer %d: %w", n, err)
			}
		}(i)
	}
	wg.Wait()
	close(errs)

	for err := range errs {
		t.Error(err)
	}
}

func TestSafeSegment(t *testing.T) {
	tests := []struct {
		name  string
		input string
		want  string
	}{
		{name: "lowercases and dashes", input: "My Prompt", want: "my-prompt"},
		{name: "strips traversal characters", input: "../../etc", want: "etc"},
		{name: "collapses symbols", input: "a__b!!c", want: "a-b-c"},
		{name: "empty input", input: "", want: ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := safeSegment(tt.input); got != tt.want {
				t.Fatalf("safeSegment(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}
