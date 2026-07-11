package ocr

import (
	"encoding/json"
	"time"
)

type Extractor struct {
	ID            string           `json:"id"`
	WorkspaceID   string           `json:"workspaceId"`
	Slug          string           `json:"slug"`
	Name          string           `json:"name"`
	Description   string           `json:"description"`
	Status        string           `json:"status"`
	Owner         string           `json:"owner"`
	Tags          []string         `json:"tags"`
	FailureReason *string          `json:"failureReason"`
	LatestVersion ExtractorVersion `json:"latestVersion"`
	CreatedAt     time.Time        `json:"createdAt"`
	UpdatedAt     time.Time        `json:"updatedAt"`
}

type ExtractorVersion struct {
	ID                   string          `json:"id"`
	Version              int             `json:"version"`
	Provider             string          `json:"provider"`
	ProviderConfigJSON   json.RawMessage `json:"providerConfigJson"`
	InputTypes           []string        `json:"inputTypes"`
	OutputSchemaJSON     json.RawMessage `json:"outputSchemaJson"`
	PromptTemplate       string          `json:"promptTemplate"`
	NormalizationJSON    json.RawMessage `json:"normalizationJson"`
	ConfidencePolicyJSON json.RawMessage `json:"confidencePolicyJson"`
	FallbackPolicyJSON   json.RawMessage `json:"fallbackPolicyJson"`
}

type CreateExtractorRequest struct {
	Slug          string   `json:"slug"`
	Name          string   `json:"name"`
	Description   string   `json:"description"`
	Status        string   `json:"status"`
	Owner         string   `json:"owner"`
	Tags          []string `json:"tags"`
	FailureReason *string  `json:"failureReason"`
	Version       struct {
		Provider             string          `json:"provider"`
		ProviderConfigJSON   json.RawMessage `json:"providerConfigJson"`
		InputTypes           []string        `json:"inputTypes"`
		OutputSchemaJSON     json.RawMessage `json:"outputSchemaJson"`
		PromptTemplate       string          `json:"promptTemplate"`
		NormalizationJSON    json.RawMessage `json:"normalizationJson"`
		ConfidencePolicyJSON json.RawMessage `json:"confidencePolicyJson"`
		FallbackPolicyJSON   json.RawMessage `json:"fallbackPolicyJson"`
	} `json:"version"`
}

type Binding struct {
	ID                  string    `json:"id"`
	WorkspaceID         string    `json:"workspaceId"`
	ExtractorVersionID  string    `json:"extractorVersionId"`
	Name                string    `json:"name"`
	ConsumerType        string    `json:"consumerType"`
	ConsumerID          string    `json:"consumerId"`
	ConsumerName        string    `json:"consumerName"`
	Trigger             string    `json:"trigger"`
	Enabled             bool      `json:"enabled"`
	MinConfidence       float64   `json:"minConfidence"`
	LowConfidenceAction string    `json:"lowConfidenceAction"`
	TriggerClassIDs     []string  `json:"triggerClassIds"`
	CreatedAt           time.Time `json:"createdAt"`
	UpdatedAt           time.Time `json:"updatedAt"`
}

type CreateBindingRequest struct {
	ExtractorVersionID  string          `json:"extractorVersionId"`
	Name                string          `json:"name"`
	ConsumerType        string          `json:"consumerType"`
	ConsumerID          string          `json:"consumerId"`
	ConsumerName        string          `json:"consumerName"`
	Trigger             string          `json:"trigger"`
	Enabled             *bool           `json:"enabled"`
	MinConfidence       float64         `json:"minConfidence"`
	LowConfidenceAction string          `json:"lowConfidenceAction"`
	TriggerClassIDs     []string        `json:"triggerClassIds"`
	ConfigJSON          json.RawMessage `json:"configJson"`
}

type TaxonomyClass struct {
	ID          string    `json:"id"`
	WorkspaceID *string   `json:"workspaceId"`
	Visibility  string    `json:"visibility"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type Run struct {
	ID                 string          `json:"id"`
	WorkspaceID        string          `json:"workspaceId"`
	ExtractorVersionID string          `json:"extractorVersionId"`
	BindingID          *string         `json:"bindingId"`
	SourceType         string          `json:"sourceType"`
	SourceURI          string          `json:"sourceUri"`
	Status             string          `json:"status"`
	Provider           string          `json:"provider"`
	ModelID            *string         `json:"modelId"`
	Confidence         *float64        `json:"confidence"`
	LatencyMs          *int            `json:"latencyMs"`
	InputTokens        *int            `json:"inputTokens"`
	OutputTokens       *int            `json:"outputTokens"`
	CostUSD            *float64        `json:"costUsd"`
	AttemptsJSON       json.RawMessage `json:"attempts"`
	OutputJSON         json.RawMessage `json:"outputJson"`
	ErrorMessage       *string         `json:"errorMessage"`
	CreatedAt          time.Time       `json:"createdAt"`
	CompletedAt        *time.Time      `json:"completedAt"`
}

type CreateRunRequest struct {
	ExtractorVersionID string          `json:"extractorVersionId"`
	BindingID          *string         `json:"bindingId"`
	SourceType         string          `json:"sourceType"`
	SourceURI          string          `json:"sourceUri"`
	Provider           string          `json:"provider"`
	OutputJSON         json.RawMessage `json:"outputJson"`
}
