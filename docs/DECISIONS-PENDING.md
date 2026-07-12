# Decisions Pending / Logged

Reversible decisions taken by the backend agent where the design docs did not fully answer the question, plus open questions awaiting a real decision. Format: date, decision, rationale, how to reverse.

---

## Decided (reversible, logged)

### 2026-07-10 — Platform-scoped catalog rows: nullable `workspace_id` + CHECK

[tools-redesign.md §4](./tools-redesign.md) prefers an explicit `visibility` flag over "a nullable column or a reserved workspace", but a `visibility='platform'` row still needs a value for `workspace_id NOT NULL`. Migration `000003` combines the flag with the minimal mechanical consequence: `workspace_id` becomes nullable, and a CHECK constraint (`*_scope_consistency`) enforces `workspace` rows have a workspace and `platform` rows have none. A partial unique index keeps platform slugs unique. Reverse: drop the CHECK and restore NOT NULL (down migration does this).

### 2026-07-10 — Workspace timezone default: `UTC`

v1-lessons rule #3 makes timezone a workspace attribute but names no default. `UTC` is the only industry-neutral choice; tenants override at creation or via settings. Reverse: change the column default.

### 2026-07-10 — Migration runner: golang-migrate via docker-compose service

architecture.md §10 left goose vs golang-migrate open; the Phase 1 instructions chose golang-migrate. Wired as a `migrate` service (official image) that runs after Postgres is healthy and before the backend starts. In deploys it must run as a release step, not from the serving binary.

### 2026-07-11 — Chat streaming lives in the `api` service

architecture.md §3 says the api service "never calls LLMs" — chat streaming is the deliberate exception: SSE is interactive latency, not queue work, and routing it through the worker would add a queue hop plus a relay channel for no isolation gain at current scale. Mitigation of the v1 failure mode that motivated the rule: the loop (`internal/chat/loop.go`) never holds a DB connection or transaction across a provider call — every read/write is a per-statement pool call. Reverse: move the loop behind a `chat.turn` queue task and relay events; the Emitter abstraction already isolates transport.

### 2026-07-11 — `llm_calls` reuses the existing `model_prices` (no `effective_from`)

The Phase-2 spec sketched `model_prices(model_id, ..., effective_from)`, but migration 000006 already created the table with workspace overrides (v1-lessons rule #3). Reused as-is; price history via migration diffs instead of `effective_from` rows. Reverse: add the column and switch the cost query to `ORDER BY effective_from DESC`.

### 2026-07-11 — LLM API keys from environment (per-org `secret_ref` pending)

llmruntime providers read `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GOOGLE_API_KEY` from the environment, same as ocrexec. The per-organization Secret Manager path (architecture.md §6) stays open — needs the secrets resolver that tool `secret_ref` execution also waits on.

### 2026-07-11 — RAG v0: one `halfvec(1536)` column, dims requested via MRL

rag-design.md §3 left the mixed-dims question open (it sketched `halfvec(3072)` + "constrain v0 to models ≤ 3072"). v0 standardizes the column at **`halfvec(1536)`** and asks providers for 1536-dim vectors through their `dimensions` / MRL parameter (`text-embedding-3-*`, `gemini-embedding` support it). KB configs with `embeddingDims > 1536` are rejected with 400. Rationale: half the index memory, and every supported model can emit 1536. Reverse: widen the column (new migration re-creating the HNSW index) or split tables by dims-family as the design doc anticipates.

### 2026-07-11 — MCP transports: streamable HTTP + SSE only, no stdio

MCP integration uses the official Go SDK (`modelcontextprotocol/go-sdk`). Supported transports: **streamable HTTP** (primary, 2025-03-26 spec) and **SSE** (legacy servers). `stdio` is excluded deliberately: it means spawning tenant-controlled processes inside a multi-tenant service — a sandboxing problem in the same class as platform-hosted custom code (tools-redesign.md §6). The API rejects `transport: "stdio"`; the answer for local servers is to front them with an HTTP transport on the tenant's side. Reverse: add a stdio transport behind an isolation runner if the platform ever operates first-party MCP servers.

### 2026-07-11 — Post-review security hardening (session 4 review)

Code review of the auth/chat/RAG/MCP round surfaced four issues, fixed as follows:

- **`X-Forwarded-For` trust is opt-in** (`TRUST_PROXY_HEADERS`, default false): the login rate limiter and audit-event IPs previously trusted the header unconditionally, letting any client spoof a fresh IP per attempt (rate-limit bypass) or forge audit IPs. Shared resolution now lives in `internal/clientip`. Enable the flag only behind Apigee/LB.
- **Invitation acceptance no longer mutates existing members** (`ON CONFLICT DO NOTHING`): a stale invite could previously rewrite an existing member's role, including demoting the sole owner — bypassing the last-owner guard on the direct member-update path. Accepting while already a member now keeps the current role; role changes go through `PATCH /members/{userId}` only.
- **Tenant-supplied URL fetches are public-network only** (`internal/safehttp`, used by KB ingestion and OCR): the dial hook rejects loopback/private/link-local (incl. the cloud metadata IP) after DNS resolution, closing the SSRF read-primitive. Consequence: url-sourced documents cannot point at localhost in local dev — use text documents instead. Reverse: an allowlist flag if a legitimate internal-fetch use case appears.
- **Register bootstrap TOCTOU** (two concurrent first-registers could both bootstrap) — accepted as-is: deployment-time-only window, negligible in practice. Revisit with an advisory lock if it ever matters.

### 2026-07-11 — No orchestration framework (Eino evaluated)

The agent runtime stays a hand-rolled loop (`internal/chat/loop.go`) over native provider SDKs/APIs plus the official MCP Go SDK. Eino (CloudWeGo) was evaluated and rejected for now: it is pre-1.0 with breaking changes between releases, its MCP integration goes through mark3labs' unofficial client while we already use the official `modelcontextprotocol/go-sdk`, and there is no production evidence outside ByteDance. The loop we need (steps, tools, streaming, retries, budget) is a few hundred lines we fully control and test. Reference point: Zep's June-2026 analysis of Go agent stacks reached the same conclusion (own loop + native SDKs + official MCP). Reevaluate if Eino ships 1.0 **and** the roadmap demands graph-based multi-agent orchestration.

### 2026-07-11 — Capabilities modeled without runtime

`agent_capabilities.capability_type` keeps the full modeled set from migration 000001 (`tool`, `skill`, `mcp_server`, `knowledge_base`, `ocr_extractor`, `subagent`) — no schema change — but the capabilities API only accepts the types that have a runtime today (`tool`, `knowledge_base`, `mcp_server`). `skill`/`subagent`/`ocr_extractor` (and the `planner`/`router` routing modes that would drive them) are rejected with `422 "not executable yet"` so the frontend can distinguish "invalid" from "not yet". When a runtime lands, acceptance is a validation-list change, not a migration.

### 2026-07-11 — kb_search scope via reserved argument injection

**Hardened post-review (same day):** the loop now overwrites the reserved argument unconditionally (even to nil) so a model-supplied scope can never reach any tool, and the capabilities API rejects attaching the platform `kb_search` row as a plain `tool` capability with 422 (`nativetools.AttachedVia` models which native tools are granted through another capability type). Previously, a kb_search spec without KB attachments would have let the model's own `_allowedKnowledgeBaseIds` pass through to the search.

The KB restriction for the native `kb_search` tool travels as a reserved argument (`_allowedKnowledgeBaseIds`) that the chat loop always overwrites before execution, instead of extending the `toolexec.NativeTool` interface with a per-call context struct. Rationale: zero interface churn for the only native tool that needs scoping today; the model cannot widen the scope (the loop overwrites unconditionally) and cross-workspace access is impossible anyway (repository queries are workspace-filtered). Cost: the injected scope shows up in `tool_runs.args_json` (harmless — ids only). Reverse: if a second native tool needs caller context, extend `NativeTool.Execute` with a typed `CallContext` and drop the reserved key.

### 2026-07-11 — Chat retry semantics: total attempts, any-emission cutoff

Two interpretations settled while implementing provider retries: (1) `CHAT_PROVIDER_MAX_RETRIES=3` counts **total attempts per step** (first call + retries), matching the "máximo 3 intentos" intent even though the name says retries; (2) retries are disabled once **any** stream event reached the client — not just `text_delta` but also `tool_use_start` — because a replayed tool_use would duplicate in the SSE stream exactly like replayed text. Both are documented in `.env.example`.

### 2026-07-11 — Capabilities API: PUT full replacement (vs PATCH incremental)

`PUT /agents/{id}/versions/{version}/capabilities` replaces the whole list atomically instead of offering incremental PATCH/POST-per-row endpoints. Rationale: the capability list is small (units, not hundreds), the natural UI is "edit the set and save", full replacement makes the operation idempotent and trivially auditable (one event per save), and it avoids diff semantics (what does PATCH mean for a removed row vs a disabled one?). Cost: read-modify-write races between two concurrent editors resolve as last-write-wins — acceptable at this scale. Reverse: add `PATCH /capabilities/{capId}` for per-row toggles later; the PUT contract stays valid alongside it.

### 2026-07-11 — Chat history budget: char/4 estimator, no auto-summary

The history sent to providers is pruned to `CHAT_HISTORY_TOKEN_BUDGET` (default 100k) with a **~4-chars-per-token estimator** instead of a real tokenizer, and pruning simply drops the oldest messages (tool_use/tool_result groups whole, synthetic `[earlier messages truncated]` notice, DB persistence untouched). Rationale: a real tokenizer is per-provider (tiktoken/sentencepiece), adds dependencies and CPU on every turn, and the budget is a safety valve, not billing — a ±20% estimate error is absorbed by setting the budget below the model context. Automatic summarization of dropped history was considered and deferred: it costs an extra LLM call per long conversation and introduces summary-quality failure modes. Reverse: the pruning is isolated in `internal/chat/budget.go`; swap `estimateMessageTokens` for a tokenizer or insert a summarizer step without touching the loop.

### 2026-07-12 — Cloud Tasks driver: DB row stays the record, Cloud Tasks is only the dispatcher

The `cloudtasks` queue driver (closing the "Cloud Tasks client" pending) keeps writing every task to `queue_tasks` exactly like the postgres driver — status, attempts, `last_error`, dead-letter flag — and *additionally* creates a Cloud Tasks task that pushes to the worker. Rationale: the DB row is the observability surface (the stuck-queue playbook in deploy-gcp.md queries it), the idempotency anchor (`ON CONFLICT (id) DO NOTHING`, and the Cloud Tasks task is *named* with the same ID so GCP dedupes too), and it makes the two drivers behaviorally identical from the product's point of view. Cost: one extra insert per enqueue and the possibility of a `queued` row whose `CreateTask` failed (surfaced by the playbook query; the caller also gets the error). Reverse: drop the `Record` call in `CloudTasksClient.Enqueue` and rely on Cloud Tasks' own console for visibility.

### 2026-07-12 — One Cloud Tasks queue per task kind

`kb.ingest_document`, `kb.reembed` and `ocr.run` each get their own queue (`<prefix>-<kind>`, mapping in `queue.QueueID`) instead of one shared queue with the kind in the payload. Rationale: per-kind `max_concurrent_dispatches` and rate caps — the whole point of adopting Cloud Tasks is hard backpressure (architecture.md §5), and OCR (provider-rate-limited) must be throttleable independently of ingestion; pausing one workload (`gcloud tasks queues pause`) must not stop the others. Cost: a new kind requires adding a queue in `05-queues.sh`. Reverse: point `QueueID` at a single queue name; the payload already carries the kind.

### 2026-07-12 — Worker push endpoint: OIDC with double check, retries governed by the queue

When `QUEUE_DRIVER=cloudtasks`, `cmd/worker` serves HTTP (`POST /internal/tasks/execute`, `GET /healthz`) instead of polling. Security is layered: Cloud Run `ingress=internal` + `--no-allow-unauthenticated` with `roles/run.invoker` only for the tasks SA (platform layer), and the app itself re-validates the OIDC token — audience must be `CLOUD_TASKS_WORKER_URL` and signer email must equal `CLOUD_TASKS_SERVICE_ACCOUNT` — so a platform misconfig alone cannot expose task execution. Retry/backoff belongs to the queue config (`05-queues.sh`), not the driver: the worker answers 2xx=done / 5xx=retry, and dead-letters the DB row on the delivery it knows to be the last (`X-CloudTasks-TaskRetryCount`+1 ≥ `CLOUD_TASKS_MAX_ATTEMPTS`, which must mirror the queue's `max_attempts`), answering 200 on that final failure so redelivery stops deterministically even if the two values drift. Idempotency: a delivery for an already-succeeded/dead-lettered row is acknowledged with 200 without re-executing.

### 2026-07-12 — Prompt git mirror is ephemeral on Cloud Run

`PROMPT_GIT_REPO_PATH` points at the Cloud Run instance filesystem (in-memory, per-instance, lost on scale-down). Accepted deliberately: Postgres is the source of truth for prompts and their audit trail (architecture.md §7); the git mirror is a debugging convenience that regenerates as prompts are saved. Consequence: the mirror is per-instance and starts empty on new instances — do not build tooling on top of it in production. Reverse: mount a Cloud Storage FUSE volume or a GCS-backed sync if a durable mirror ever matters.

## Open (need a real decision)

- **Provider error bodies reach the client SSE verbatim** — pre-existing: upstream error messages (OpenAI/Google response bodies, Anthropic SDK strings) flow into the chat `error` event and tool_result errors unfiltered. They can contain provider-internal details (model names, org ids, request ids). Decide a sanitization/mapping layer (client-safe message + full detail only in logs/llm_calls) before exposing chat to end users.
- **kb_search multi-KB searches run sequentially** — one embed (cached per embedding config) + one hybrid search per attached KB, in series. Fine for the expected 1–3 KBs per agent; parallelize with an errgroup (bounded, per-KB embeds still before each Search) if agents start attaching many KBs and tool latency shows it.

- **Unify chat vs vision provider hierarchies** — `llmruntime.Provider` (chat streaming + tools) and `ocrexec.VisionProvider` (multimodal structured output) remain two parallel families per provider, now sharing `internal/modelid` (id parsing) and `internal/llmtrace` (costing). Design sketch for the eventual unification: one `internal/llm providers` package exposing per-provider clients with capability interfaces (`Chatter`, `Embedder`, `Extractor`) implemented on a single client struct per vendor — shared: auth/env config, base URLs, HTTP client, error typing (`ProviderError`), retry classification, tracing hooks; NOT shared: request/response mapping (streaming SSE accumulation vs one-shot structured output are genuinely different protocols) and the OCR fallback-chain logic, which stays in ocrexec. Not done this round: it touches every provider file across two runtimes for zero behavior change, and the OCR redesign may still reshape VisionProvider (pdf inputs, multi-page). Trigger to revisit: adding a fourth provider or per-org `secret_ref` key resolution (which would otherwise be implemented twice).

- **Prompts audit unification** — every domain (agents, tools, ocr, skills, channels, mcp-servers, knowledge-bases, contacts) writes to `audit_events`; prompts keep their own dedicated `prompt_audit_events` + git mirror. Decide whether prompts should dual-write to the global feed.

- **In-house LLM trace/span storage design** — partially closed 2026-07-11: the `llm_calls` trace table ships with AI chat (see api-contracts.md as it lands); the full span-correlation + UI design remains open (architecture.md §7).

## Closed

- **Cloud Tasks client** — closed 2026-07-12: real `cloudtasks` driver + worker push mode implemented (`internal/queue/cloudtasks.go`, `internal/worker/push.go`); deploy assets in `deploy/gcp/`, runbook in [deploy-gcp.md](./deploy-gcp.md). Decisions logged above (DB record + external dispatcher, queue per kind, OIDC double check, ephemeral prompt mirror).
- **pgvector index strategy** — decided 2026-07-11, see [rag-design.md](./rag-design.md): pgvector ≥ 0.8, `halfvec` + HNSW (cosine), FTS + RRF hybrid, iterative index scans for tenant filters, binary quantization as opt-in scale valve.
- **Auth & RBAC** — decided 2026-07-11: local email+password provider (argon2id) behind an `IdentityProvider` abstraction ready for external IdPs (OAuth/OIDC, Firebase, JumpCloud); server-side sessions with HTTP-only cookies; org-level roles (owner/admin/member/viewer); `AUTH_MODE=disabled|required` for the migration window. Implemented in `backend/internal/auth` (migration `000013`); see architecture.md §10 and api-contracts.md § Auth.
