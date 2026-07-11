package contacts

import "time"

type Contact struct {
	ID                string     `json:"id"`
	WorkspaceID       string     `json:"workspaceId"`
	ExternalID        string     `json:"externalId"`
	Name              string     `json:"name"`
	Email             string     `json:"email"`
	Phone             string     `json:"phone"`
	PrimaryChannel    string     `json:"primaryChannel"`
	Status            string     `json:"status"`
	Consent           string     `json:"consent"`
	Owner             string     `json:"owner"`
	Tags              []string   `json:"tags"`
	Segments          []string   `json:"segments"`
	ConversationCount int        `json:"conversationCount"`
	LastSeenAt        *time.Time `json:"lastSeenAt"`
	CreatedAt         time.Time  `json:"createdAt"`
	UpdatedAt         time.Time  `json:"updatedAt"`
}

type UpsertContactRequest struct {
	ExternalID     string   `json:"externalId"`
	Name           string   `json:"name"`
	Email          string   `json:"email"`
	Phone          string   `json:"phone"`
	PrimaryChannel string   `json:"primaryChannel"`
	Status         string   `json:"status"`
	Consent        string   `json:"consent"`
	Owner          string   `json:"owner"`
	Tags           []string `json:"tags"`
	Segments       []string `json:"segments"`
}
