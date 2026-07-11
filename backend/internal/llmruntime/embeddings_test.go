package llmruntime

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func newTestOpenAIEmbedder(t *testing.T, serverURL string) *OpenAIEmbedder {
	t.Helper()
	t.Setenv("OPENAI_API_KEY", "test-key")
	t.Setenv("OPENAI_BASE_URL", serverURL)
	return NewOpenAIEmbedder()
}

func newTestGoogleEmbedder(t *testing.T, serverURL string) *GoogleEmbedder {
	t.Helper()
	t.Setenv("GOOGLE_API_KEY", "test-key")
	t.Setenv("GOOGLE_GENAI_BASE_URL", serverURL)
	return NewGoogleEmbedder()
}

func TestEmbedderSetFor(t *testing.T) {
	openai := &OpenAIEmbedder{}
	set := EmbedderSet{"openai": openai}

	tests := []struct {
		name    string
		modelID string
		want    Embedder
		wantErr string
	}{
		{name: "registered provider", modelID: "openai/text-embedding-3-small", want: openai},
		{name: "unregistered provider", modelID: "google/gemini-embedding-001", wantErr: "no embedder registered"},
		{name: "malformed model id", modelID: "text-embedding-3-small", wantErr: "must be provider/model"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := set.For(tt.modelID)
			if tt.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
					t.Fatalf("For(%q) error = %v, want containing %q", tt.modelID, err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("For(%q) unexpected error: %v", tt.modelID, err)
			}
			if got != tt.want {
				t.Fatalf("For(%q) = %v, want %v", tt.modelID, got, tt.want)
			}
		})
	}
}

func TestOpenAIEmbedderRequestBody(t *testing.T) {
	tests := []struct {
		name     string
		req      EmbedRequest
		wantDims *float64 // nil = field must be absent
	}{
		{
			name: "dims set includes dimensions",
			req: EmbedRequest{
				ModelID: "openai/text-embedding-3-small",
				Dims:    256,
				Inputs:  []string{"first", "second", "third"},
			},
			wantDims: floatPtr(256),
		},
		{
			name: "dims zero omits dimensions",
			req: EmbedRequest{
				ModelID: "openai/text-embedding-3-small",
				Inputs:  []string{"only"},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var body map[string]any
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/embeddings" {
					t.Errorf("path = %q, want /embeddings", r.URL.Path)
				}
				if got := r.Header.Get("Authorization"); got != "Bearer test-key" {
					t.Errorf("Authorization = %q, want Bearer test-key", got)
				}
				raw, err := io.ReadAll(r.Body)
				if err != nil {
					t.Errorf("read body: %v", err)
				}
				if err := json.Unmarshal(raw, &body); err != nil {
					t.Errorf("decode body: %v", err)
				}
				writeOpenAIEmbeddings(w, len(tt.req.Inputs), false)
			}))
			defer server.Close()

			embedder := newTestOpenAIEmbedder(t, server.URL)
			if _, err := embedder.Embed(context.Background(), tt.req); err != nil {
				t.Fatalf("Embed: %v", err)
			}

			if got := body["model"]; got != "text-embedding-3-small" {
				t.Errorf("model = %v, want text-embedding-3-small", got)
			}
			if got := body["encoding_format"]; got != "float" {
				t.Errorf("encoding_format = %v, want float", got)
			}
			inputs, ok := body["input"].([]any)
			if !ok {
				t.Fatalf("input = %T, want array", body["input"])
			}
			if len(inputs) != len(tt.req.Inputs) {
				t.Fatalf("len(input) = %d, want %d", len(inputs), len(tt.req.Inputs))
			}
			for i, want := range tt.req.Inputs {
				if inputs[i] != want {
					t.Errorf("input[%d] = %v, want %q", i, inputs[i], want)
				}
			}
			dims, present := body["dimensions"]
			if tt.wantDims == nil {
				if present {
					t.Errorf("dimensions = %v, want absent", dims)
				}
			} else if dims != *tt.wantDims {
				t.Errorf("dimensions = %v, want %v", dims, *tt.wantDims)
			}
		})
	}
}

func TestOpenAIEmbedderResponseOrder(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Indexes deliberately out of order: result must follow input order.
		writeOpenAIEmbeddings(w, 3, true)
	}))
	defer server.Close()

	embedder := newTestOpenAIEmbedder(t, server.URL)
	vectors, err := embedder.Embed(context.Background(), EmbedRequest{
		ModelID: "openai/text-embedding-3-small",
		Inputs:  []string{"a", "b", "c"},
	})
	if err != nil {
		t.Fatalf("Embed: %v", err)
	}
	if len(vectors) != 3 {
		t.Fatalf("len(vectors) = %d, want 3", len(vectors))
	}
	// writeOpenAIEmbeddings encodes vector i as [i, i, i].
	for i, vector := range vectors {
		want := float32(i)
		if len(vector) != 3 || vector[0] != want {
			t.Errorf("vectors[%d] = %v, want [%v %v %v]", i, vector, want, want, want)
		}
	}
}

func TestOpenAIEmbedderErrors(t *testing.T) {
	tests := []struct {
		name    string
		handler http.HandlerFunc
		wantErr string
	}{
		{
			name: "count mismatch",
			handler: func(w http.ResponseWriter, r *http.Request) {
				writeOpenAIEmbeddings(w, 1, false) // 2 inputs, 1 embedding
			},
			wantErr: "expected 2 embeddings, got 1",
		},
		{
			name: "non-200 with error message",
			handler: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusTooManyRequests)
				fmt.Fprint(w, `{"error":{"message":"rate limited"}}`)
			},
			wantErr: "429: rate limited",
		},
		{
			name: "non-200 with opaque body",
			handler: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusInternalServerError)
				fmt.Fprint(w, "boom")
			},
			wantErr: "500",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(tt.handler)
			defer server.Close()

			embedder := newTestOpenAIEmbedder(t, server.URL)
			_, err := embedder.Embed(context.Background(), EmbedRequest{
				ModelID: "openai/text-embedding-3-small",
				Inputs:  []string{"a", "b"},
			})
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("Embed error = %v, want containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestOpenAIEmbedderMissingKey(t *testing.T) {
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("OPENAI_BASE_URL", "http://127.0.0.1:0")
	embedder := NewOpenAIEmbedder()
	_, err := embedder.Embed(context.Background(), EmbedRequest{
		ModelID: "openai/text-embedding-3-small",
		Inputs:  []string{"a"},
	})
	if err == nil || !strings.Contains(err.Error(), "OPENAI_API_KEY") {
		t.Fatalf("Embed error = %v, want mention of OPENAI_API_KEY", err)
	}
}

func TestGoogleEmbedderRequestBody(t *testing.T) {
	tests := []struct {
		name     string
		req      EmbedRequest
		wantDims *float64 // nil = field must be absent
	}{
		{
			name: "dims set includes outputDimensionality",
			req: EmbedRequest{
				ModelID: "google/gemini-embedding-001",
				Dims:    768,
				Inputs:  []string{"uno", "dos"},
			},
			wantDims: floatPtr(768),
		},
		{
			name: "dims zero omits outputDimensionality",
			req: EmbedRequest{
				ModelID: "google/gemini-embedding-001",
				Inputs:  []string{"solo"},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var body struct {
				Requests []map[string]any `json:"requests"`
			}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				wantPath := "/models/gemini-embedding-001:batchEmbedContents"
				if r.URL.Path != wantPath {
					t.Errorf("path = %q, want %q", r.URL.Path, wantPath)
				}
				if got := r.Header.Get("x-goog-api-key"); got != "test-key" {
					t.Errorf("x-goog-api-key = %q, want test-key", got)
				}
				raw, err := io.ReadAll(r.Body)
				if err != nil {
					t.Errorf("read body: %v", err)
				}
				if err := json.Unmarshal(raw, &body); err != nil {
					t.Errorf("decode body: %v", err)
				}
				writeGoogleEmbeddings(w, len(tt.req.Inputs))
			}))
			defer server.Close()

			embedder := newTestGoogleEmbedder(t, server.URL)
			if _, err := embedder.Embed(context.Background(), tt.req); err != nil {
				t.Fatalf("Embed: %v", err)
			}

			if len(body.Requests) != len(tt.req.Inputs) {
				t.Fatalf("len(requests) = %d, want %d", len(body.Requests), len(tt.req.Inputs))
			}
			for i, request := range body.Requests {
				if got := request["model"]; got != "models/gemini-embedding-001" {
					t.Errorf("requests[%d].model = %v, want models/gemini-embedding-001", i, got)
				}
				text := textOfGoogleContent(t, request["content"])
				if text != tt.req.Inputs[i] {
					t.Errorf("requests[%d] text = %q, want %q", i, text, tt.req.Inputs[i])
				}
				dims, present := request["outputDimensionality"]
				if tt.wantDims == nil {
					if present {
						t.Errorf("requests[%d].outputDimensionality = %v, want absent", i, dims)
					}
				} else if dims != *tt.wantDims {
					t.Errorf("requests[%d].outputDimensionality = %v, want %v", i, dims, *tt.wantDims)
				}
			}
		})
	}
}

func TestGoogleEmbedderResponseParsing(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeGoogleEmbeddings(w, 2)
	}))
	defer server.Close()

	embedder := newTestGoogleEmbedder(t, server.URL)
	vectors, err := embedder.Embed(context.Background(), EmbedRequest{
		ModelID: "google/gemini-embedding-001",
		Inputs:  []string{"a", "b"},
	})
	if err != nil {
		t.Fatalf("Embed: %v", err)
	}
	if len(vectors) != 2 {
		t.Fatalf("len(vectors) = %d, want 2", len(vectors))
	}
	// writeGoogleEmbeddings encodes vector i as [i, i, i].
	for i, vector := range vectors {
		want := float32(i)
		if len(vector) != 3 || vector[0] != want {
			t.Errorf("vectors[%d] = %v, want [%v %v %v]", i, vector, want, want, want)
		}
	}
}

func TestGoogleEmbedderErrors(t *testing.T) {
	tests := []struct {
		name    string
		handler http.HandlerFunc
		wantErr string
	}{
		{
			name: "count mismatch",
			handler: func(w http.ResponseWriter, r *http.Request) {
				writeGoogleEmbeddings(w, 3) // 2 inputs, 3 embeddings
			},
			wantErr: "expected 2 embeddings, got 3",
		},
		{
			name: "non-200",
			handler: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusForbidden)
				fmt.Fprint(w, `{"error":{"message":"key invalid"}}`)
			},
			wantErr: "403",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(tt.handler)
			defer server.Close()

			embedder := newTestGoogleEmbedder(t, server.URL)
			_, err := embedder.Embed(context.Background(), EmbedRequest{
				ModelID: "google/gemini-embedding-001",
				Inputs:  []string{"a", "b"},
			})
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("Embed error = %v, want containing %q", err, tt.wantErr)
			}
		})
	}
}

func TestGoogleEmbedderMissingKey(t *testing.T) {
	t.Setenv("GOOGLE_API_KEY", "")
	t.Setenv("GOOGLE_GENAI_BASE_URL", "http://127.0.0.1:0")
	embedder := NewGoogleEmbedder()
	_, err := embedder.Embed(context.Background(), EmbedRequest{
		ModelID: "google/gemini-embedding-001",
		Inputs:  []string{"a"},
	})
	if err == nil || !strings.Contains(err.Error(), "GOOGLE_API_KEY") {
		t.Fatalf("Embed error = %v, want mention of GOOGLE_API_KEY", err)
	}
}

// writeOpenAIEmbeddings responds with count embeddings; vector i is [i, i, i].
// When reversed, the data array is emitted with descending indexes to prove
// ordering happens by index, not array position.
func writeOpenAIEmbeddings(w http.ResponseWriter, count int, reversed bool) {
	type item struct {
		Index     int       `json:"index"`
		Embedding []float32 `json:"embedding"`
	}
	data := make([]item, 0, count)
	for i := 0; i < count; i++ {
		index := i
		if reversed {
			index = count - 1 - i
		}
		v := float32(index)
		data = append(data, item{Index: index, Embedding: []float32{v, v, v}})
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string]any{"data": data}); err != nil {
		panic(err)
	}
}

// writeGoogleEmbeddings responds with count embeddings in order; vector i is
// [i, i, i].
func writeGoogleEmbeddings(w http.ResponseWriter, count int) {
	type item struct {
		Values []float32 `json:"values"`
	}
	embeddings := make([]item, 0, count)
	for i := 0; i < count; i++ {
		v := float32(i)
		embeddings = append(embeddings, item{Values: []float32{v, v, v}})
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(map[string]any{"embeddings": embeddings}); err != nil {
		panic(err)
	}
}

func textOfGoogleContent(t *testing.T, content any) string {
	t.Helper()
	object, ok := content.(map[string]any)
	if !ok {
		t.Fatalf("content = %T, want object", content)
	}
	parts, ok := object["parts"].([]any)
	if !ok || len(parts) != 1 {
		t.Fatalf("content.parts = %v, want single-element array", object["parts"])
	}
	part, ok := parts[0].(map[string]any)
	if !ok {
		t.Fatalf("content.parts[0] = %T, want object", parts[0])
	}
	text, ok := part["text"].(string)
	if !ok {
		t.Fatalf("content.parts[0].text = %v, want string", part["text"])
	}
	return text
}

func floatPtr(v float64) *float64 { return &v }
