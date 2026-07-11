package prompts

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

type GitMirror struct {
	root string
	// locks serializes commits per workspace repo: concurrent writes to the
	// same repo race on the index and produce interleaved commits.
	locks *sync.Map // workspace ID -> *sync.Mutex
}

type mirrorPayload struct {
	Prompt   Prompt
	Action   string
	Actor    Actor
	Template string
}

func NewGitMirror(root string) GitMirror {
	return GitMirror{root: root, locks: &sync.Map{}}
}

func (g GitMirror) CommitPrompt(ctx context.Context, prompt Prompt, action string, actor Actor) (string, string, error) {
	lock, _ := g.locks.LoadOrStore(prompt.WorkspaceID, &sync.Mutex{})
	mu := lock.(*sync.Mutex)
	mu.Lock()
	defer mu.Unlock()

	workspaceRoot := filepath.Join(g.root, safeSegment(prompt.WorkspaceID))
	if err := os.MkdirAll(workspaceRoot, 0o755); err != nil {
		return "", "", err
	}
	if err := g.ensureRepo(ctx, workspaceRoot); err != nil {
		return "", "", err
	}

	relDir := filepath.Join(append([]string{"prompts"}, safeFolder(prompt.Folder)...)...)
	absDir := filepath.Join(workspaceRoot, relDir)
	if err := os.MkdirAll(absDir, 0o755); err != nil {
		return "", "", err
	}

	base := safeSegment(prompt.Slug)
	if base == "" {
		base = safeSegment(prompt.ID)
	}
	templatePath := filepath.Join(absDir, base+extensionForMode(prompt.EditorMode))
	metaPath := filepath.Join(absDir, base+".meta.json")

	if action == "deleted" || action == "archived" {
		_ = os.Remove(templatePath)
	} else if err := os.WriteFile(templatePath, []byte(prompt.Template), 0o644); err != nil {
		return "", "", err
	}

	meta, err := json.MarshalIndent(mirrorPayload{Prompt: prompt, Action: action, Actor: actor, Template: ""}, "", "  ")
	if err != nil {
		return "", "", err
	}
	if err := os.WriteFile(metaPath, meta, 0o644); err != nil {
		return "", "", err
	}

	if _, _, err := runGit(ctx, workspaceRoot, "add", "--all"); err != nil {
		return "", "", err
	}
	diff, _, err := runGit(ctx, workspaceRoot, "diff", "--cached", "--", relDir)
	if err != nil {
		return "", "", err
	}
	if strings.TrimSpace(diff) == "" {
		sha, _, err := runGit(ctx, workspaceRoot, "rev-parse", "HEAD")
		if err != nil {
			return "", "", err
		}
		return strings.TrimSpace(sha), "", nil
	}

	message := fmt.Sprintf("%s prompt %s %s", action, prompt.Slug, prompt.Version)
	if _, _, err := runGit(ctx, workspaceRoot, "commit", "-m", message); err != nil {
		return "", "", err
	}
	sha, _, err := runGit(ctx, workspaceRoot, "rev-parse", "HEAD")
	if err != nil {
		return "", "", err
	}

	return strings.TrimSpace(sha), diff, nil
}

func (g GitMirror) ensureRepo(ctx context.Context, dir string) error {
	if _, err := os.Stat(filepath.Join(dir, ".git")); os.IsNotExist(err) {
		if _, _, err := runGit(ctx, dir, "init"); err != nil {
			return err
		}
	}
	if _, _, err := runGit(ctx, dir, "config", "user.name", "Chatbots Platform"); err != nil {
		return err
	}
	_, _, err := runGit(ctx, dir, "config", "user.email", "prompts@chatbots-platform.local")
	return err
}

func runGit(ctx context.Context, dir string, args ...string) (string, string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	stdout, err := cmd.Output()
	if err != nil {
		stderr := ""
		if exitErr, ok := err.(*exec.ExitError); ok {
			stderr = string(exitErr.Stderr)
		}
		return string(stdout), stderr, fmt.Errorf("git %s failed: %s: %w", strings.Join(args, " "), stderr, err)
	}
	return string(stdout), "", nil
}

func safeFolder(folder string) []string {
	parts := strings.Split(filepath.ToSlash(folder), "/")
	safe := make([]string, 0, len(parts))
	for _, part := range parts {
		segment := safeSegment(part)
		if segment != "" && segment != "." && segment != ".." {
			safe = append(safe, segment)
		}
	}
	if len(safe) == 0 {
		return []string{"general"}
	}
	return safe
}

func safeSegment(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var builder strings.Builder
	previousDash := false
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			builder.WriteRune(r)
			previousDash = false
			continue
		}
		if !previousDash && builder.Len() > 0 {
			builder.WriteByte('-')
			previousDash = true
		}
	}
	return strings.Trim(builder.String(), "-")
}

func extensionForMode(mode string) string {
	switch mode {
	case "xml":
		return ".xml"
	case "plain":
		return ".txt"
	default:
		return ".md"
	}
}
