package mcpservers

import (
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
)

type McpServer struct {
	ID              string     `json:"id"`
	WorkspaceID     string     `json:"workspaceId"`
	Slug            string     `json:"slug"`
	Name            string     `json:"name"`
	Description     string     `json:"description"`
	Endpoint        string     `json:"endpoint"`
	Transport       string     `json:"transport"`
	AuthMode        string     `json:"authMode"`
	SecretRef       *string    `json:"secretRef"`
	Status          string     `json:"status"`
	Owner           string     `json:"owner"`
	Tags            []string   `json:"tags"`
	AgentIDs        []string   `json:"agentIds"`
	ToolCount       int        `json:"toolCount"`
	LastHeartbeatAt *time.Time `json:"lastHeartbeatAt"`
	CreatedAt       time.Time  `json:"createdAt"`
	UpdatedAt       time.Time  `json:"updatedAt"`
}

// UpsertMcpServerRequest is shared by create and update. SecretRef is a
// Secret Manager reference only; raw secret values are never stored.
type UpsertMcpServerRequest struct {
	Slug        string   `json:"slug"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Endpoint    string   `json:"endpoint"`
	Transport   string   `json:"transport"`
	AuthMode    string   `json:"authMode"`
	SecretRef   string   `json:"secretRef"`
	Status      string   `json:"status"`
	Owner       string   `json:"owner"`
	Tags        []string `json:"tags"`
	AgentIDs    []string `json:"agentIds"`
}

func (r *UpsertMcpServerRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	r.Endpoint = strings.TrimSpace(r.Endpoint)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Transport == "" {
		r.Transport = "http"
	}
	if r.AuthMode == "" {
		r.AuthMode = "none"
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	// The columns are TEXT[] NOT NULL; nil slices would insert SQL NULL.
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if r.AgentIDs == nil {
		r.AgentIDs = []string{}
	}
}
