package channels

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/aleon/chatbots-platform/backend/internal/id"
)

type Channel struct {
	ID            string          `json:"id"`
	WorkspaceID   string          `json:"workspaceId"`
	Slug          string          `json:"slug"`
	Name          string          `json:"name"`
	Description   string          `json:"description"`
	Provider      string          `json:"provider"`
	Status        string          `json:"status"`
	AgentID       string          `json:"agentId"`
	Inbox         string          `json:"inbox"`
	Owner         string          `json:"owner"`
	Tags          []string        `json:"tags"`
	WebhookURL    string          `json:"webhookUrl"`
	ConfigJSON    json.RawMessage `json:"configJson"`
	SecretRef     *string         `json:"secretRef"`
	EventCount24h int             `json:"eventCount24h"`
	LastEventAt   *time.Time      `json:"lastEventAt"`
	CreatedAt     time.Time       `json:"createdAt"`
	UpdatedAt     time.Time       `json:"updatedAt"`
}

// UpsertChannelRequest carries both create and update (full replacement)
// payloads. SecretRef is a Secret Manager reference — never a secret value.
type UpsertChannelRequest struct {
	Slug        string          `json:"slug"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Provider    string          `json:"provider"`
	Status      string          `json:"status"`
	AgentID     string          `json:"agentId"`
	Inbox       string          `json:"inbox"`
	Owner       string          `json:"owner"`
	Tags        []string        `json:"tags"`
	ConfigJSON  json.RawMessage `json:"configJson"`
	SecretRef   string          `json:"secretRef"`
}

func (r *UpsertChannelRequest) applyDefaults() {
	r.Name = strings.TrimSpace(r.Name)
	if r.Slug == "" {
		r.Slug = id.Slug(r.Name)
	}
	if r.Provider == "" {
		r.Provider = "api"
	}
	if r.Status == "" {
		r.Status = "draft"
	}
	if r.Tags == nil {
		r.Tags = []string{}
	}
	if len(r.ConfigJSON) == 0 || !json.Valid(r.ConfigJSON) {
		r.ConfigJSON = []byte(`{}`)
	}
}

func webhookURL(channelID string) string {
	return "/api/v1/channels/" + channelID + "/webhook"
}
