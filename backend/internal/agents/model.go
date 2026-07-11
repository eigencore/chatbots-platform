package agents

import (
	"encoding/json"
	"time"
)

type Agent struct {
	ID            string       `json:"id"`
	WorkspaceID   string       `json:"workspaceId"`
	Slug          string       `json:"slug"`
	Name          string       `json:"name"`
	Description   string       `json:"description"`
	Status        string       `json:"status"`
	Icon          string       `json:"icon"`
	Color         string       `json:"color"`
	Owner         string       `json:"owner"`
	LatestVersion AgentVersion `json:"latestVersion"`
	CreatedAt     time.Time    `json:"createdAt"`
	UpdatedAt     time.Time    `json:"updatedAt"`
}

type AgentVersion struct {
	ID            string          `json:"id"`
	Version       int             `json:"version"`
	ModelID       string          `json:"modelId"`
	PromptRef     string          `json:"promptRef"`
	PromptVersion *int            `json:"promptVersion"`
	Temperature   *float64        `json:"temperature"`
	MaxSteps      int             `json:"maxSteps"`
	RoutingMode   string          `json:"routingMode"`
	ResponseMode  string          `json:"responseMode"`
	ConfigJSON    json.RawMessage `json:"configJson"`
}

type CreateAgentRequest struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Status      string `json:"status"`
	Icon        string `json:"icon"`
	Color       string `json:"color"`
	Owner       string `json:"owner"`
	Version     struct {
		ModelID       string          `json:"modelId"`
		PromptRef     string          `json:"promptRef"`
		PromptVersion *int            `json:"promptVersion"`
		Temperature   *float64        `json:"temperature"`
		MaxSteps      int             `json:"maxSteps"`
		RoutingMode   string          `json:"routingMode"`
		ResponseMode  string          `json:"responseMode"`
		ConfigJSON    json.RawMessage `json:"configJson"`
	} `json:"version"`
}
