# RAG & Vector Search Design (pgvector)

Status: **adopted** — 2026-07-11. Closes the "pgvector index strategy" open decision in [DECISIONS-PENDING.md](./DECISIONS-PENDING.md).
Companion docs: [architecture.md](./architecture.md) §10, [v1-lessons.md](./v1-lessons.md) (lesson #7: RAG settings must be per-KB configuration).

---

## 1. Decisions at a glance

| Concern | Decision |
|---|---|
| Engine | **pgvector ≥ 0.8** in the platform Postgres (extension, not a separate DB) |
| Embedding storage | **`halfvec(dims)`** (fp16 — half the memory, negligible recall loss) |
| ANN index | **HNSW** with `halfvec_cosine_ops`; `m=16`, `ef_construction=64`; `ef_search` tunable per query |
| Keyword search | Postgres FTS: generated `tsvector` column + GIN, per-KB language config |
| Hybrid fusion | **Reciprocal Rank Fusion (RRF, k=60)** in SQL; mode selectable per query (`hybrid` \| `semantic` \| `keyword`) |
| Tenancy filtering | `WHERE workspace_id AND kb_id` + pgvector 0.8 **iterative index scans** |
| Scale path | **Binary quantization + rescore** (opt-in per KB, only when a KB exceeds ~1M chunks) |
| Embedding config | **Per KB**: provider, model, dimensions, chunk size/overlap, FTS language (v1 lesson #7) |
| Ingestion | Async in the **worker** via the queue (idempotent, batched, DLQ) |
| Not doing (now) | IVFFlat, separate vector DB, GraphRAG, cross-encoder re-ranking (hook reserved) |

## 2. Why these choices

- **pgvector over a dedicated vector DB:** one less moving part (v1 ran Vespa on a hand-managed VM), transactional consistency with tenant data, and the same RLS/workspace isolation story as everything else. At our scale (support KBs: 10³–10⁶ chunks per tenant) pgvector HNSW is comfortably within state of the art.
- **pgvector ≥ 0.8 is a hard requirement:** it added *iterative index scans*, which fix the classic HNSW-with-filters failure (scan returns K nearest, the workspace filter discards most, you get too few/zero results). Without 0.8 semantics, per-tenant filtered search is unreliable.
- **`halfvec`:** fp16 halves memory and index size with ~no recall loss. It also raises the HNSW dimension ceiling: HNSW indexes cap at **2,000 dims for `vector` but 4,000 for `halfvec`** — so 3,072-dim models (e.g. `text-embedding-3-large`) are only HNSW-indexable via `halfvec`. Full-precision originals are not kept; fp16 is the stored truth.
- **HNSW over IVFFlat:** better recall/latency, no training step, no degradation as data drifts (IVFFlat centroids go stale and need re-clustering). IVFFlat's only win is build speed/memory — acceptable cost since builds are per-KB and incremental.
- **RRF over score blending:** cosine similarities and `ts_rank` live on incomparable scales; rank-based fusion is robust without calibration and is the industry default for first-pass hybrid retrieval.
- **Binary quantization is a scale valve, not the default:** BQ (`bit(dims)` expression index + Hamming distance) cuts memory ~16× vs fp16 but costs real recall on some embedding models; it requires oversampling (fetch ~5× topK by Hamming, rescore with the stored `halfvec` by cosine). Complexity not justified until a KB is huge.
- **GraphRAG: deferred.** Indexing cost is high (LLM entity/relation extraction over the whole corpus), and for typical support/product KBs the win over hybrid+chunking is unproven. Revisit for highly relational corpora (org charts, codebases, regulations). Logged as future work, not scaffolded.

## 3. Schema

```sql
-- migration NNN: requires CREATE EXTENSION IF NOT EXISTS vector;
-- docker-compose: postgres image switches to pgvector/pgvector:pg18

CREATE TABLE kb_documents (
    id            TEXT PRIMARY KEY,
    workspace_id  TEXT NOT NULL REFERENCES workspaces(id),
    kb_id         TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    source_type   TEXT NOT NULL CHECK (source_type IN ('text', 'url', 'file')),
    source_uri    TEXT NOT NULL DEFAULT '',
    content_hash  TEXT NOT NULL,              -- sha256; idempotency key
    status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','processing','ready','failed','dead_lettered')),
    error_message TEXT NULL,
    chunk_count   INTEGER NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (kb_id, content_hash)
);

CREATE TABLE kb_chunks (
    id              TEXT PRIMARY KEY,
    workspace_id    TEXT NOT NULL,
    kb_id           TEXT NOT NULL,
    document_id     TEXT NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
    chunk_index     INTEGER NOT NULL,
    content         TEXT NOT NULL,
    token_count     INTEGER NOT NULL DEFAULT 0,
    embedding       halfvec(3072) NULL,       -- dims per KB config; NULL until embedded
    embedding_model TEXT NOT NULL,            -- detects config drift → re-embed
    tsv             tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX kb_chunks_embedding_hnsw ON kb_chunks
    USING hnsw (embedding halfvec_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX kb_chunks_tsv_gin ON kb_chunks USING gin (tsv);
CREATE INDEX kb_chunks_kb ON kb_chunks (kb_id, workspace_id);
```

Notes:
- Column dims are fixed per table; since dims vary per KB config, the pragmatic v0 is one platform-wide dims value (3072) with lower-dim models zero-padded — **no**: instead, constrain v0 to models with dims ≤ 3072 and store at the model's native dims using `halfvec(3072)` only if all KBs share it. If mixed dims become real, split by dims-family tables. Log the choice taken in DECISIONS-PENDING.
- FTS language: v0 uses `'simple'` (language-neutral, exact-token). Per-KB `regconfig` (spanish/english) is a column on `knowledge_bases` applied at query time (`to_tsquery(kb.fts_language, ...)`) — the generated column stays `simple` to remain language-agnostic; language-specific stemming applies on the query side or via a second computed column if quality demands it.

`knowledge_bases` gains config columns: `embedding_provider`, `embedding_model`, `embedding_dims`, `chunk_size` (default 500 tokens), `chunk_overlap` (default 50), `fts_language` (default `simple`).

## 4. Ingestion pipeline (worker)

`kb.ingest_document` queue task: parse → chunk (per-KB size/overlap) → embed in batches (≤100 chunks/request) → upsert chunks → mark document `ready`. Rules:

- **Idempotent:** re-delivery re-processes safely (`UNIQUE (kb_id, content_hash)` for documents; chunks replaced atomically per document).
- **Connection discipline:** release DB connections during embedding API calls ([architecture.md](./architecture.md) §4).
- Failures follow queue semantics: retries with backoff → `dead_lettered` + `error_message`.
- Model change on a KB enqueues a re-embed sweep (chunks with stale `embedding_model`).

## 5. Search

`POST /api/v1/knowledge-bases/{id}/search` → `{ query, topK=8, mode=hybrid, efSearch? }`.

Semantic leg (with iterative scan + per-query recall knob):

```sql
SET LOCAL hnsw.ef_search = $efSearch;            -- default 40; raise for recall
SET LOCAL hnsw.iterative_scan = relaxed_order;   -- pgvector ≥ 0.8
SELECT id, 1 - (embedding <=> $qvec) AS similarity
FROM kb_chunks
WHERE kb_id = $1 AND workspace_id = $2
ORDER BY embedding <=> $qvec
LIMIT $topK * 2;
```

Keyword leg: `tsv @@ websearch_to_tsquery($lang, $query)` ranked by `ts_rank_cd`, same filters, `LIMIT topK * 2`.

Fusion: RRF in SQL (`score = Σ 1/(60 + rank_i)`), return topK with per-leg ranks + fused score so the UI can show *why* a chunk matched. Response includes chunk content, document name, scores, and metadata.

The query embedding is one external API call — made **before** acquiring any DB connection.

## 6. Scale valve: binary quantization (opt-in, documented for later)

When a KB exceeds ~1M chunks: add `USING hnsw ((binary_quantize(embedding)::bit(dims)) bit_hamming_ops)` expression index; query fetches `topK * 5` by Hamming, rescores those rows by exact `halfvec` cosine, returns topK. Enabled per KB via a config flag. Not built in v0 — this section exists so the schema above (which keeps `halfvec` as stored truth) is known-compatible.

## 7. Deferred

- Cross-encoder / LLM re-ranking stage (hook: search response shape already carries per-leg ranks).
- Golden-query eval sets per KB (mirrors the OCR eval pattern).
- GraphRAG (§2 rationale).
- Partial HNSW indexes per hot KB if p99 degrades with many tenants in one table.
