// Package knowledgebases implements RAG knowledge bases per
// docs/rag-design.md: storage CRUD, async document ingestion (worker) and
// hybrid vector+keyword search over pgvector.
package knowledgebases

import (
	"encoding/json"
	"time"
)

type KnowledgeBase struct {
	ID                string     `json:"id"`
	WorkspaceID       string     `json:"workspaceId"`
	Slug              string     `json:"slug"`
	Name              string     `json:"name"`
	Description       string     `json:"description"`
	Source            string     `json:"source"`
	Status            string     `json:"status"`
	EmbeddingProvider string     `json:"embeddingProvider"`
	EmbeddingModel    string     `json:"embeddingModel"`
	EmbeddingDims     int        `json:"embeddingDims"`
	ChunkSize         int        `json:"chunkSize"`
	ChunkOverlap      int        `json:"chunkOverlap"`
	FTSLanguage       string     `json:"ftsLanguage"`
	VectorStore       string     `json:"vectorStore"`
	Owner             string     `json:"owner"`
	Tags              []string   `json:"tags"`
	AgentIDs          []string   `json:"agentIds"`
	DocumentCount     int        `json:"documentCount"`
	ChunkCount        int        `json:"chunkCount"`
	LastIndexedAt     *time.Time `json:"lastIndexedAt"`
	CreatedAt         time.Time  `json:"createdAt"`
	UpdatedAt         time.Time  `json:"updatedAt"`
}

type UpsertKnowledgeBaseRequest struct {
	Slug              string   `json:"slug"`
	Name              string   `json:"name"`
	Description       string   `json:"description"`
	Source            string   `json:"source"`
	Status            string   `json:"status"`
	EmbeddingProvider string   `json:"embeddingProvider"`
	EmbeddingModel    string   `json:"embeddingModel"`
	EmbeddingDims     int      `json:"embeddingDims"`
	ChunkSize         int      `json:"chunkSize"`
	ChunkOverlap      int      `json:"chunkOverlap"`
	FTSLanguage       string   `json:"ftsLanguage"`
	Owner             string   `json:"owner"`
	Tags              []string `json:"tags"`
	AgentIDs          []string `json:"agentIds"`
}

type Document struct {
	ID              string    `json:"id"`
	KnowledgeBaseID string    `json:"knowledgeBaseId"`
	Title           string    `json:"title"`
	SourceURI       string    `json:"sourceUri"`
	MimeType        string    `json:"mimeType"`
	Content         string    `json:"content"`
	SourceType      string    `json:"sourceType"`
	Status          string    `json:"status"`
	ErrorMessage    *string   `json:"errorMessage"`
	ChunkCount      int       `json:"chunkCount"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

type CreateDocumentRequest struct {
	Title      string `json:"title"`
	SourceURI  string `json:"sourceUri"`
	MimeType   string `json:"mimeType"`
	Content    string `json:"content"`
	SourceType string `json:"sourceType"`
}

type SearchRequest struct {
	Query    string `json:"query"`
	TopK     int    `json:"topK"`
	Mode     string `json:"mode"`
	EfSearch int    `json:"efSearch"`
}

type SearchResult struct {
	ChunkID      string          `json:"chunkId"`
	DocumentID   string          `json:"documentId"`
	DocumentName string          `json:"documentName"`
	Content      string          `json:"content"`
	ChunkIndex   int             `json:"chunkIndex"`
	Score        float64         `json:"score"`
	SemanticRank *int            `json:"semanticRank"`
	KeywordRank  *int            `json:"keywordRank"`
	MetadataJSON json.RawMessage `json:"metadataJson"`
}

type SearchResponse struct {
	Mode    string         `json:"mode"`
	Results []SearchResult `json:"results"`
}
