package nativetools

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/aleon/chatbots-platform/backend/internal/kbingest"
	"github.com/aleon/chatbots-platform/backend/internal/knowledgebases"
	"github.com/aleon/chatbots-platform/backend/internal/llmruntime"
	"github.com/aleon/chatbots-platform/backend/internal/toolexec"
	"github.com/jackc/pgx/v5/pgxpool"
)

// KBSearchSlug is the catalog slug of the knowledge-base search native tool.
const KBSearchSlug = "kb.search"

// AllowedKnowledgeBaseIDsArg is a reserved argument the chat loop injects
// (and always overwrites — the model cannot set it): the knowledge base ids
// attached to the calling agent version. kb.search refuses to search outside
// this scope.
const AllowedKnowledgeBaseIDsArg = "_allowedKnowledgeBaseIds"

// attachedViaCapabilityType maps native tool slugs whose access is modeled
// through a dedicated capability type. Attaching them directly as
// capability_type='tool' is rejected: it would expose the tool without the
// scope that capability type carries (for kb.search, the allowed-KB list).
var attachedViaCapabilityType = map[string]string{
	KBSearchSlug: "knowledge_base",
}

// AttachedVia reports the capability type that grants access to a native
// tool, for tools that must not be attached as a plain 'tool' capability.
func AttachedVia(slug string) (capabilityType string, ok bool) {
	capabilityType, ok = attachedViaCapabilityType[slug]
	return capabilityType, ok
}

const (
	kbSearchDefaultTopK = 8
	kbSearchMaxTopK     = 20
	kbSearchEfSearch    = 40
)

// KBSearch implements toolexec.NativeTool: hybrid (semantic + keyword, RRF)
// search over the agent's attached knowledge bases, reusing the same
// repository search the public endpoint uses (docs/rag-design.md §5).
type KBSearch struct {
	pool      *pgxpool.Pool
	embedders llmruntime.EmbedderSet
}

func NewKBSearch(pool *pgxpool.Pool, embedders llmruntime.EmbedderSet) *KBSearch {
	return &KBSearch{pool: pool, embedders: embedders}
}

func (t *KBSearch) Definition() toolexec.NativeDefinition {
	return toolexec.NativeDefinition{
		Slug: KBSearchSlug,
		Name: "Knowledge base search",
		Description: "Search the knowledge bases attached to this agent and return the most relevant text chunks. " +
			"Uses hybrid semantic + keyword retrieval. Call it whenever the user asks something the knowledge bases may answer.",
		InputSchema: json.RawMessage(`{
			"type": "object",
			"properties": {
				"query": {"type": "string", "description": "Natural-language search query"},
				"knowledgeBaseId": {"type": "string", "description": "Optional: restrict the search to one attached knowledge base"},
				"topK": {"type": "integer", "description": "Number of results to return (default 8, max 20)"}
			},
			"required": ["query"]
		}`),
		OutputSchema: json.RawMessage(`{
			"type": "object",
			"properties": {
				"results": {
					"type": "array",
					"items": {
						"type": "object",
						"properties": {
							"knowledgeBaseId": {"type": "string"},
							"documentId": {"type": "string"},
							"documentName": {"type": "string"},
							"chunkId": {"type": "string"},
							"chunkIndex": {"type": "integer"},
							"score": {"type": "number"},
							"content": {"type": "string"}
						}
					}
				}
			}
		}`),
	}
}

// KBSearchResult is one returned chunk.
type KBSearchResult struct {
	KnowledgeBaseID string  `json:"knowledgeBaseId"`
	DocumentID      string  `json:"documentId"`
	DocumentName    string  `json:"documentName"`
	ChunkID         string  `json:"chunkId"`
	ChunkIndex      int     `json:"chunkIndex"`
	Score           float64 `json:"score"`
	Content         string  `json:"content"`
}

type kbSearchOutput struct {
	Results []KBSearchResult `json:"results"`
}

// Execute searches every target KB and merges results by fused score.
// Golden rule honored: each query embedding is an external call made between
// per-statement pool calls — no DB connection is held across it.
func (t *KBSearch) Execute(ctx context.Context, workspaceID string, args map[string]any) (any, error) {
	if t.pool == nil {
		return nil, errors.New("kb.search: storage is not configured")
	}

	query, _ := args["query"].(string)
	if strings.TrimSpace(query) == "" {
		return nil, errors.New("kb.search: query is required")
	}
	topK, err := intArg(args, "topK", kbSearchDefaultTopK)
	if err != nil {
		return nil, err
	}
	if topK < 1 {
		topK = kbSearchDefaultTopK
	}
	if topK > kbSearchMaxTopK {
		topK = kbSearchMaxTopK
	}

	allowed := stringSlice(args[AllowedKnowledgeBaseIDsArg])
	if len(allowed) == 0 {
		return nil, errors.New("kb.search: no knowledge bases are attached to this agent")
	}

	targets := allowed
	if requested, _ := args["knowledgeBaseId"].(string); requested != "" {
		if !contains(allowed, requested) {
			return nil, fmt.Errorf("kb.search: knowledge base %q is not attached to this agent", requested)
		}
		targets = []string{requested}
	}

	repo := knowledgebases.NewRepository(t.pool)
	merged := make([]KBSearchResult, 0, topK*len(targets))
	// One embedding call per distinct (model, dims) config across the targets.
	vectorCache := map[string]string{}
	searched := 0

	for _, kbID := range targets {
		kb, err := repo.Get(ctx, workspaceID, kbID)
		if knowledgebases.IsNotFound(err) {
			continue // archived/deleted after being attached; skip, don't fail the turn
		}
		if err != nil {
			return nil, fmt.Errorf("kb.search: load knowledge base %q: %w", kbID, err)
		}

		cacheKey := fmt.Sprintf("%s|%d", kb.EmbeddingModel, kb.EmbeddingDims)
		vector, ok := vectorCache[cacheKey]
		if !ok {
			embedder, err := t.embedders.For(kb.EmbeddingModel)
			if err != nil {
				return nil, fmt.Errorf("kb.search: %w", err)
			}
			// External call — made while no DB connection is held.
			vectors, err := embedder.Embed(ctx, llmruntime.EmbedRequest{
				ModelID: kb.EmbeddingModel, Dims: kb.EmbeddingDims, Inputs: []string{query},
			})
			if err != nil {
				return nil, fmt.Errorf("kb.search: embed query: %w", err)
			}
			vector = kbingest.EncodeVector(vectors[0])
			vectorCache[cacheKey] = vector
		}

		results, err := repo.Search(ctx, kb, knowledgebases.SearchRequest{
			Query: query, TopK: topK, Mode: "hybrid", EfSearch: kbSearchEfSearch,
		}, vector)
		if err != nil {
			return nil, fmt.Errorf("kb.search: search %q: %w", kbID, err)
		}
		for _, result := range results {
			merged = append(merged, KBSearchResult{
				KnowledgeBaseID: kb.ID,
				DocumentID:      result.DocumentID,
				DocumentName:    result.DocumentName,
				ChunkID:         result.ChunkID,
				ChunkIndex:      result.ChunkIndex,
				Score:           result.Score,
				Content:         result.Content,
			})
		}
		searched++
	}

	if searched == 0 {
		return nil, errors.New("kb.search: none of the attached knowledge bases exist anymore")
	}

	// RRF scores are rank-based and comparable across KBs; merge by score.
	sort.SliceStable(merged, func(i, j int) bool { return merged[i].Score > merged[j].Score })
	if len(merged) > topK {
		merged = merged[:topK]
	}
	return kbSearchOutput{Results: merged}, nil
}

func intArg(args map[string]any, key string, fallback int) (int, error) {
	value, ok := args[key]
	if !ok || value == nil {
		return fallback, nil
	}
	switch v := value.(type) {
	case float64:
		return int(v), nil
	case int:
		return v, nil
	case json.Number:
		n, err := v.Int64()
		if err != nil {
			return 0, fmt.Errorf("kb.search: %s must be an integer", key)
		}
		return int(n), nil
	default:
		return 0, fmt.Errorf("kb.search: %s must be an integer", key)
	}
}

func stringSlice(value any) []string {
	switch v := value.(type) {
	case []string:
		return v
	case []any:
		out := make([]string, 0, len(v))
		for _, item := range v {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

func contains(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}
