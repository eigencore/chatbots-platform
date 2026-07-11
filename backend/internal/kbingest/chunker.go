// Package kbingest is the worker-side RAG ingestion pipeline
// (docs/rag-design.md §4): parse → chunk → embed in batches → atomic chunk
// replace, plus the re-embed sweep when a KB changes embedding model.
package kbingest

import "strings"

// Chunk splits text into chunks of ~size tokens with overlap tokens of
// context carried between consecutive chunks. Tokens are approximated as
// whitespace-delimited words — deterministic and language-neutral, which is
// what ingestion idempotency needs; a model-exact tokenizer is not required
// for chunk sizing.
func Chunk(text string, size, overlap int) []string {
	if size <= 0 {
		size = 500
	}
	if overlap < 0 {
		overlap = 0
	}
	if overlap >= size {
		overlap = size - 1
	}
	words := strings.Fields(text)
	if len(words) == 0 {
		return nil
	}

	step := size - overlap
	chunks := make([]string, 0, (len(words)+step-1)/step)
	for start := 0; start < len(words); start += step {
		end := start + size
		if end > len(words) {
			end = len(words)
		}
		chunks = append(chunks, strings.Join(words[start:end], " "))
		if end == len(words) {
			break
		}
	}
	return chunks
}

// TokenCount is the same approximation Chunk uses.
func TokenCount(text string) int {
	return len(strings.Fields(text))
}
