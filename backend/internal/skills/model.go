package skills

import "time"

type Skill struct {
	ID              string          `json:"id"`
	WorkspaceID     string          `json:"workspaceId"`
	Slug            string          `json:"slug"`
	Name            string          `json:"name"`
	Description     string          `json:"description"`
	Category        string          `json:"category"`
	Status          string          `json:"status"`
	Owner           string          `json:"owner"`
	Tags            []string        `json:"tags"`
	Instructions    string          `json:"instructions"`
	ExpectedContext string          `json:"expectedContext"`
	OutputBehavior  string          `json:"outputBehavior"`
	PromptBindings  []PromptBinding `json:"promptBindings"`
	RelatedToolIDs  []string        `json:"relatedToolIds"`
	AgentIDs        []string        `json:"agentIds"`
	CreatedAt       time.Time       `json:"createdAt"`
	UpdatedAt       time.Time       `json:"updatedAt"`
}

// PromptBinding is the resolved view of a skill_prompt_bindings row:
// promptName and promptVersion are filled server-side from prompts.
type PromptBinding struct {
	PromptID      string `json:"promptId"`
	PromptName    string `json:"promptName"`
	PromptVersion string `json:"promptVersion"`
	Role          string `json:"role"`
}

type UpsertSkillRequest struct {
	Slug            string                `json:"slug"`
	Name            string                `json:"name"`
	Description     string                `json:"description"`
	Category        string                `json:"category"`
	Status          string                `json:"status"`
	Owner           string                `json:"owner"`
	Tags            []string              `json:"tags"`
	Instructions    string                `json:"instructions"`
	ExpectedContext string                `json:"expectedContext"`
	OutputBehavior  string                `json:"outputBehavior"`
	RelatedToolIDs  []string              `json:"relatedToolIds"`
	AgentIDs        []string              `json:"agentIds"`
	PromptBindings  []UpsertPromptBinding `json:"promptBindings"`
}

type UpsertPromptBinding struct {
	PromptID string `json:"promptId"`
	Role     string `json:"role"`
}
