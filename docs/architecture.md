# V2 Infrastructure Architecture

Status: **design blueprint** — updated 2026-07-17
Scope: service topology, multi-tenancy, data layer, async processing, LLM serving, observability, FinOps.
Companion docs: [v1-lessons.md](./v1-lessons.md), [ocr-redesign.md](./ocr-redesign.md), [tools-redesign.md](./tools-redesign.md).

The Go backend that originally implemented this design has been removed. The architecture decisions below remain valid as a blueprint for the rebuild — the language and implementation are open.

---

## 1. What v1 taught us

V1 is a modular Python/FastAPI monolith deployed as **six Cloud Run services from a single Docker image**, differentiated by `ROLE`/`SERVICE_TYPE` env vars (platform, agent, webhook, media-processor, kb-sync, gateway). That shape produced the costs of microservices without their benefits:

| Problem | Evidence (in `../ai-platform`) |
|---|---|
| Coupled deploys: every push redeploys all six services; selective deploys abandoned due to a bash precedence bug | `.github/workflows/deploy-backend.yml:225-231` |
| Six always-warm instances (`min_instances=1` each) regardless of load | `infra/environments/dev/main.tf:556-817` |
| Postgres as SPOF: `db-f1-micro`, zonal, no HA; connection exhaustion (2,651 HTTP 500s in one day) because the agent runtime **holds a DB connection while awaiting the LLM for 6–30s** | `specs/agent-db-connection-exhaustion.md` |
| No backpressure on ingestion: Pub/Sub **push** endpoints have no concurrency cap; webhook bursts (1,844 req/min) trigger self-amplifying retry storms | `specs/agent-pubsub-backpressure.md` |
| Errors answered with HTTP 200 to suppress Pub/Sub retries — messages silently dropped instead of dead-lettered | `backend/cheo/api/v1/endpoints/media_processor/process_image.py:580,669` |
| Tenant configuration living in code (per-org Python folders), same client fragmented across 5 out-of-sync orgs | `backend/cheo/agent/ocr/orgs/cashea-*/` — see [ocr-redesign.md](./ocr-redesign.md) |
| Ghost/stuck conversations from the outbox pattern when a turn is cut mid-flight | `specs/prevent-stuck-conversations-and-duplicates.md` |
| FinOps blind spot: token usage went only to a third-party tracing SaaS; internal `Usage` table never populated; no per-plan limits, no cost alerts | `specs/persist-llm-token-usage.md` |
| Cross-workspace data leaks in the UI (logical isolation only, no defense in depth) | `specs/fix-cross-workspace-dropdowns.md` |
| Only dev has provisioned infra; staging/prod declared but empty — no environment parity | `CONTRIBUTING.md`, `infra/environments/` |

What v1 got **right** (keep): Workload Identity Federation for CI (no service-account keys), modular Terraform per environment, LLM provider fallback chains, Redis for tenant-config caching, the Organization → Workspace hierarchy, and structured logging.

---

## 2. Guiding principle: split by load profile, not by domain

V1 cut services by domain (kb-sync, media, webhook…) while sharing one image and one DB — maximal operational surface, minimal isolation. The real workload profiles are three:

- **(a) Synchronous, light** — CRUD, config, catalogs. Milliseconds, latency-sensitive.
- **(b) Bursty ingestion** — channel webhooks. Validate signature + enqueue, nothing else.
- **(c) Long-running, expensive** — agent LLM loops, OCR, KB sync. Seconds to minutes, dominated by external I/O.

Mixing (a) and (c) in the same process is what exhausted v1's DB connections. These profiles — not domains — are the service boundary.

Beyond topology, v2 adopts four platform-wide rules distilled from v1's configuration-in-code disease (full catalog of evidence in [v1-lessons.md](./v1-lessons.md)):

1. **Business-domain-agnostic:** no client domain in platform code — v2 serves any industry; nothing client-specific from v1 is ported.
2. **Every business vocabulary is a per-workspace table** (taxonomies, templates, schedules, metric definitions) — rows, not constants.
3. **Every platform default is an overridable row, never a constant** — including business timezone, a workspace attribute.
4. **Creating a workspace yields a working tenant with zero code steps** — no per-org folders, hidden setup URLs, or redeploys.

## 3. Service topology: two services

| Service | Responsibilities | Scaling |
|---|---|---|
| **`api`** | Control plane: CRUD, prompts, catalogs, settings. Also webhook ingestion (HMAC validation + enqueue — too cheap to justify its own service initially). **Never calls LLMs.** | CPU/RPS. `min_instances=1`. |
| **`worker`** | Data plane: agent execution, OCR runs, KB sync. Consumes queues exclusively. | Queue depth. Can scale to zero. |

Two deployable units from one codebase. The implementation language is open — the previous Go implementation has been removed and will be rebuilt.

Explicitly dropped from v1's topology:

- **Gateway service** — Apigee / the load balancer already fills that role.
- **Cloud Functions** — the signup gate moves into the backend once auth lands.
- **Separate webhook/media/kb-sync services** — folded into `api` (ingestion) and `worker` (processing). The ingestion path gets extracted into its own service only if burst volume ever demands it; until then Apigee rate limiting (SpikeArrest) is the first line of defense.

Deploys are selective per service from day one, and staging must exist before anything is promoted to prod.

## 4. Data layer and multi-tenancy

**Shared schema with tenant discriminator columns is the right call at this scale.** Hardening on top:

1. **Organization → Workspace hierarchy.** Every org-scoped table carries `organization_id`, workspace-scoped tables carry both.
2. **Row-Level Security as defense in depth.** Each request sets `SET LOCAL app.org_id = ...`; RLS policies make a missing `WHERE` clause return zero rows instead of leaking cross-tenant data — the exact bug class v1 hit. Tradeoff: adds friction (every connection needs the `SET`); accepted, given v1's history.
3. **Rule: never hold a DB connection across an LLM call.** The worker's pattern is: read state → release connection → call LLM → acquire connection → write. This removes the root cause of v1's connection exhaustion.
4. **Cloud SQL sized honestly:** HA (regional) + automated backups in prod from day one; per-instance pool limits budgeted against real `max_connections` (PgBouncer if arithmetic gets tight); `statement_timeout` and per-query context timeouts everywhere.
5. **Tenant configuration always lives in Postgres, never in code.** (The central lesson of v1's OCR — see companion doc.)

Postgres (with pgvector) is the **only** stateful piece: queue, RAG index, sessions, LLM traces, and audit all live there. No Redis, no message broker, no external vector DB, no third-party observability.

## 5. Async processing and backpressure

- **Cloud Tasks is the default queue** for all expensive work: it provides `max_concurrent_dispatches` (hard backpressure), retries with backoff, and per-queue rate control. This is the property whose absence caused v1's retry storms.
- **Pub/Sub only where there is real fan-out** (multiple consumers of one event). When used, the worker consumes via **pull with bounded concurrency** — never push into an uncapped HTTP endpoint.
- **Dead-letter queues instead of fake-200s.** A message failing N attempts lands in a DLQ with an alert. Nothing is silently dropped.
- **Idempotency by design:** every task carries an operation ID; the worker deduplicates on it.

## 6. LLM serving

- Direct multi-provider APIs (Anthropic, OpenAI, Google) with per-provider fallback chains.
- Model routing is per-agent/per-node configuration stored in the DB, not code.
- Provider API keys per organization via Secret Manager references (`secret_ref` columns — never store secret values).

## 7. Observability — no Langfuse, own tracing

**Decision: v2 takes zero dependency on Langfuse** (v1 used it for prompt versioning and LLM traces).

- **Prompt versioning**: solved natively — Postgres + a git mirror replace Langfuse prompt management entirely.
- **LLM trace/span storage, trace UI, and evals**: **pending design (open)**. Requirements:
  - Persist every LLM call (prompt, response, tokens, latency, model, org/workspace, conversation ID) with PII-scrubbing hooks.
  - Correlate spans across a turn (webhook → queue → agent loop → tool calls → channel reply).
  - Queryable for debugging (per-conversation timeline) and aggregable for metrics.
  - Likely shape: Postgres append-only tables partitioned by time to start; revisit columnar/analytical storage if volume demands.
- Structured logging + Cloud Logging/Monitoring for infra-level signals.

## 8. FinOps from day one

- A `usage` table records tokens **and computed USD cost** (tokens × per-model price table) per org/workspace/feature, written synchronously with each LLM call.
- Per-plan limits and cost alerts are first-class: a tenant exceeding budget degrades gracefully (block/notify) instead of surfacing on the monthly invoice.

## 9. Risks and tradeoffs (accepted)

1. **Two services means webhook bursts share the `api` process with CRUD.** Mitigated by Apigee rate limiting; ingress gets extracted only if it becomes a real problem.
2. **RLS development friction** — accepted as insurance against the cross-tenant leak class.
3. **In-house tracing is real engineering work** that Langfuse gave for free. Accepted for independence; scoped as its own design effort.

## 10. Deferred / open

- **Auth & RBAC design.** Server-side sessions (opaque tokens, HTTP-only cookie + Bearer) and org-level roles (owner/admin/member/viewer) with workspace-membership checks. Identity behind an `IdentityProvider` interface: local email+password, Firebase/OAuth/OIDC plug in later as new providers.
- **In-house LLM tracing/audit system design** (see §7).
- **Knowledge-base vector store:** `pgvector` — halfvec + HNSW, hybrid FTS+semantic search. Full strategy in [rag-design.md](./rag-design.md).
- **Agent runtime design** (conversation loop, debounce, follow-ups) — must inherit the idempotency and connection-discipline rules above.
