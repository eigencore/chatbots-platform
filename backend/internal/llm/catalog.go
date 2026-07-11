package llm

type Model struct {
	ContextWindow  int      `json:"contextWindow"`
	ID             string   `json:"id"`
	Label          string   `json:"label"`
	RecommendedFor []string `json:"recommendedFor"`
}

type Provider struct {
	ID     string  `json:"id"`
	Label  string  `json:"label"`
	Models []Model `json:"models"`
	Status string  `json:"status"`
}

type Catalog struct {
	Providers []Provider
}

func DefaultCatalog() Catalog {
	return Catalog{Providers: []Provider{
		{
			ID:    "anthropic",
			Label: "Anthropic",
			Models: []Model{
				{ContextWindow: 200000, ID: "anthropic/claude-sonnet-4-5", Label: "Claude Sonnet 4.5", RecommendedFor: []string{"support agents", "tool use", "complex routing"}},
				{ContextWindow: 200000, ID: "anthropic/claude-haiku-4-5", Label: "Claude Haiku 4.5", RecommendedFor: []string{"fast triage", "low latency"}},
			},
			Status: "available",
		},
		{
			ID:    "openai",
			Label: "OpenAI",
			Models: []Model{
				{ContextWindow: 1000000, ID: "openai/gpt-4.1", Label: "GPT-4.1", RecommendedFor: []string{"analysis", "broad compatibility"}},
				{ContextWindow: 1000000, ID: "openai/gpt-4.1-mini", Label: "GPT-4.1 Mini", RecommendedFor: []string{"cost-sensitive routing", "structured outputs"}},
			},
			Status: "available",
		},
		{
			ID:    "google",
			Label: "Google",
			Models: []Model{
				{ContextWindow: 1000000, ID: "google/gemini-2.5-pro", Label: "Gemini 2.5 Pro", RecommendedFor: []string{"long context", "document workflows"}},
				{ContextWindow: 1000000, ID: "google/gemini-2.5-flash", Label: "Gemini 2.5 Flash", RecommendedFor: []string{"fast QA", "summaries"}},
			},
			Status: "requires_secret",
		},
	}}
}

func (c Catalog) Models() []Model {
	models := make([]Model, 0)
	for _, provider := range c.Providers {
		models = append(models, provider.Models...)
	}
	return models
}
