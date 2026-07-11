package tools

import (
	"encoding/json"
	"time"
)

type Tool struct {
	ID            string      `json:"id"`
	WorkspaceID   string      `json:"workspaceId"`
	Slug          string      `json:"slug"`
	Name          string      `json:"name"`
	Description   string      `json:"description"`
	Status        string      `json:"status"`
	Owner         string      `json:"owner"`
	Tags          []string    `json:"tags"`
	LatestVersion ToolVersion `json:"latestVersion"`
	CreatedAt     time.Time   `json:"createdAt"`
	UpdatedAt     time.Time   `json:"updatedAt"`
}

type ToolVersion struct {
	ID                   string          `json:"id"`
	Version              int             `json:"version"`
	InputSchemaJSON      json.RawMessage `json:"inputSchemaJson"`
	OutputSchemaJSON     json.RawMessage `json:"outputSchemaJson"`
	InvocationType       string          `json:"invocationType"`
	InvocationConfigJSON json.RawMessage `json:"invocationConfigJson"`
	AuthMode             string          `json:"authMode"`
	SecretRef            *string         `json:"secretRef"`
	TimeoutMs            int             `json:"timeoutMs"`
	RetryPolicyJSON      json.RawMessage `json:"retryPolicyJson"`
}

type CreateToolRequest struct {
	Slug        string   `json:"slug"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Status      string   `json:"status"`
	Owner       string   `json:"owner"`
	Tags        []string `json:"tags"`
	Version     struct {
		InputSchemaJSON      json.RawMessage `json:"inputSchemaJson"`
		OutputSchemaJSON     json.RawMessage `json:"outputSchemaJson"`
		InvocationType       string          `json:"invocationType"`
		InvocationConfigJSON json.RawMessage `json:"invocationConfigJson"`
		AuthMode             string          `json:"authMode"`
		SecretRef            string          `json:"secretRef"`
		TimeoutMs            int             `json:"timeoutMs"`
		RetryPolicyJSON      json.RawMessage `json:"retryPolicyJson"`
	} `json:"version"`
}
