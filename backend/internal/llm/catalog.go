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

// DefaultCatalog lists the models the platform recommends (refreshed
// 2026-07-11 against the providers' current lineups). Prices are NOT here —
// they live in model_prices rows (v1-lessons rule #3).
func DefaultCatalog() Catalog {
	return Catalog{Providers: []Provider{
		{
			ID:    "anthropic",
			Label: "Anthropic",
			Models: []Model{
				{ContextWindow: 1000000, ID: "anthropic/claude-opus-4-8", Label: "Claude Opus 4.8", RecommendedFor: []string{"complex agents", "deep reasoning", "tool use"}},
				{ContextWindow: 1000000, ID: "anthropic/claude-sonnet-5", Label: "Claude Sonnet 5", RecommendedFor: []string{"support agents", "tool use", "complex routing"}},
				{ContextWindow: 200000, ID: "anthropic/claude-haiku-4-5", Label: "Claude Haiku 4.5", RecommendedFor: []string{"fast triage", "low latency"}},
			},
			Status: "available",
		},
		{
			ID:    "openai",
			Label: "OpenAI",
			Models: []Model{
				{ContextWindow: 1000000, ID: "openai/gpt-5.6-terra", Label: "GPT-5.6 Terra", RecommendedFor: []string{"analysis", "broad compatibility"}},
				{ContextWindow: 1000000, ID: "openai/gpt-5.6-luna", Label: "GPT-5.6 Luna", RecommendedFor: []string{"cost-sensitive routing", "structured outputs"}},
			},
			Status: "available",
		},
		{
			ID:    "google",
			Label: "Google",
			Models: []Model{
				{ContextWindow: 1000000, ID: "google/gemini-3.1-pro-preview", Label: "Gemini 3.1 Pro", RecommendedFor: []string{"long context", "document workflows"}},
				{ContextWindow: 1000000, ID: "google/gemini-3.5-flash", Label: "Gemini 3.5 Flash", RecommendedFor: []string{"fast QA", "summaries"}},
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
