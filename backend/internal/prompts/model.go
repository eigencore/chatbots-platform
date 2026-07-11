package prompts

import "time"

type Prompt struct {
	ID           string    `json:"id"`
	WorkspaceID  string    `json:"workspaceId"`
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Folder       string    `json:"folder"`
	Agent        string    `json:"agent"`
	Status       string    `json:"status"`
	Owner        string    `json:"owner"`
	Tags         []string  `json:"tags"`
	EditorMode   string    `json:"editorMode"`
	Template     string    `json:"template"`
	Variables    []string  `json:"variables"`
	Version      string    `json:"version"`
	VersionID    string    `json:"versionId"`
	GitCommitSHA *string   `json:"gitCommitSha"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

type PromptVersion struct {
	ID            string    `json:"id"`
	PromptID      string    `json:"promptId"`
	Version       string    `json:"version"`
	EditorMode    string    `json:"editorMode"`
	Template      string    `json:"template"`
	Variables     []string  `json:"variables"`
	ChangeSummary string    `json:"changeSummary"`
	GitCommitSHA  *string   `json:"gitCommitSha"`
	CreatedBy     string    `json:"createdBy"`
	CreatedAt     time.Time `json:"createdAt"`
}

type AuditEvent struct {
	ID              string    `json:"id"`
	PromptID        *string   `json:"promptId"`
	PromptVersionID *string   `json:"promptVersionId"`
	ActorID         string    `json:"actorId"`
	ActorEmail      string    `json:"actorEmail"`
	Action          string    `json:"action"`
	Diff            string    `json:"diff"`
	GitCommitSHA    *string   `json:"gitCommitSha"`
	CreatedAt       time.Time `json:"createdAt"`
}

type Actor struct {
	ID    string
	Email string
}

type UpsertPromptRequest struct {
	Agent         string   `json:"agent"`
	ChangeSummary string   `json:"changeSummary"`
	Description   string   `json:"description"`
	EditorMode    string   `json:"editorMode"`
	Folder        string   `json:"folder"`
	Name          string   `json:"name"`
	Owner         string   `json:"owner"`
	Status        string   `json:"status"`
	Tags          []string `json:"tags"`
	Template      string   `json:"template"`
	Variables     []string `json:"variables"`
}
