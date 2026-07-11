// Package knowledgebases implements storage CRUD for knowledge bases and
// their documents. Vector search is deferred until the pgvector index
// strategy is decided; document content is stored ready for chunking and
// embedding.
package knowledgebases

import (
	"time"
)

type KnowledgeBase struct {
	ID             string     `json:"id"`
	WorkspaceID    string     `json:"workspaceId"`
	Slug           string     `json:"slug"`
	Name           string     `json:"name"`
	Description    string     `json:"description"`
	Source         string     `json:"source"`
	Status         string     `json:"status"`
	EmbeddingModel string     `json:"embeddingModel"`
	VectorStore    string     `json:"vectorStore"`
	Owner          string     `json:"owner"`
	Tags           []string   `json:"tags"`
	AgentIDs       []string   `json:"agentIds"`
	DocumentCount  int        `json:"documentCount"`
	ChunkCount     int        `json:"chunkCount"`
	LastIndexedAt  *time.Time `json:"lastIndexedAt"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
}

type UpsertKnowledgeBaseRequest struct {
	Slug           string   `json:"slug"`
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	Source         string   `json:"source"`
	Status         string   `json:"status"`
	EmbeddingModel string   `json:"embeddingModel"`
	Owner          string   `json:"owner"`
	Tags           []string `json:"tags"`
	AgentIDs       []string `json:"agentIds"`
}

type Document struct {
	ID              string    `json:"id"`
	KnowledgeBaseID string    `json:"knowledgeBaseId"`
	Title           string    `json:"title"`
	SourceURI       string    `json:"sourceUri"`
	MimeType        string    `json:"mimeType"`
	Content         string    `json:"content"`
	Status          string    `json:"status"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

type CreateDocumentRequest struct {
	Title     string `json:"title"`
	SourceURI string `json:"sourceUri"`
	MimeType  string `json:"mimeType"`
	Content   string `json:"content"`
}
