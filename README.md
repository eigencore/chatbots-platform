# Chatbots Platform

Multi-tenant platform for building and operating conversational AI agents: agents with versioned prompts and capabilities, tools (declarative HTTP, JS expressions, native catalog, MCP), RAG knowledge bases on pgvector, OCR extraction pipelines, channels, contacts, a global audit feed, and email/password auth with org-level RBAC — all business-domain-agnostic (any industry, zero code steps per tenant).

## Repository layout

```
backend/    Go 1.25 — two binaries from one module:
            cmd/api    control plane + AI chat (SSE streaming)
            cmd/worker queue consumer (OCR runs, KB ingestion, re-embeds)
frontend/   React 19 + Vite + TanStack Router/Query + Tailwind 4 (bun)
docs/       design docs + API contracts (index below)
```

Postgres (with pgvector) is the **only** stateful piece: queue, RAG index, sessions, LLM traces, and audit all live there. No Redis, no message broker, no external vector DB, no third-party observability.

## Quickstart

Prerequisites: Docker, [bun](https://bun.sh). (Go only if you run the binaries outside compose.)

```bash
cp .env.example .env        # add the LLM provider keys you plan to use
docker compose up -d        # postgres (pgvector) + migrations + api + worker
cd frontend && bun install && bun run dev
```

- API: http://localhost:18080 (`GET /healthz`)
- Frontend: http://localhost:5173

**Auth** is `AUTH_MODE=disabled` by default (header-based dev identity). To exercise the real login flow, set in `.env`:

```
AUTH_MODE=required
CORS_ALLOWED_ORIGINS=http://localhost:5173
```

then restart the backend (`docker compose up -d backend`). While the `users` table is empty, the first register bootstraps the initial org owner (open signup stays closed afterwards unless `AUTH_ALLOW_OPEN_SIGNUP=true`).

All backend configuration is documented in [`.env.example`](./.env.example); everything has a sane default in `docker-compose.yml` / `backend/internal/config`.

## Testing

```bash
# Backend (repository tests need the compose Postgres running)
TEST_DATABASE_URL="postgres://chatbots:chatbots@localhost:5432/chatbots_platform?sslmode=disable" \
  go -C backend test ./...
go -C backend vet ./...

# Frontend
cd frontend
bun run typecheck && bun run lint && bun run test
```

## Deploying

Production runs on GCP: Cloud Run (api + worker), Cloud Tasks (one queue per task kind), Cloud SQL (Postgres 17 + pgvector), Firebase Hosting (frontend). Provisioning is numbered bash scripts under [`deploy/gcp/`](./deploy/gcp/); continuous deploys go through [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) (Workload Identity Federation, no keys). The full runbook — script order, secret rotation, logs, rollback, stuck-queue playbook, costs — is [docs/deploy-gcp.md](./docs/deploy-gcp.md).

Local development is unaffected: `QUEUE_DRIVER=postgres` stays the default and compose works as above.

## Documentation index

| Doc | What it covers |
|---|---|
| [docs/architecture.md](./docs/architecture.md) | v2 infrastructure design: two-service topology, multi-tenancy rules, async/backpressure, deployment posture |
| [docs/api-contracts.md](./docs/api-contracts.md) | **The API reference.** Every HTTP endpoint (method, path, request/response shapes, status codes), conventions (headers, errors), and the chat SSE event contract. Kept in sync with the code — new endpoints land here in the same commit |
| [docs/frontend-views.md](./docs/frontend-views.md) | Frontend route tree, every view's purpose and the endpoints it consumes, mock/pending status |
| [docs/rag-design.md](./docs/rag-design.md) | pgvector strategy: halfvec + HNSW, hybrid FTS+semantic search with RRF, quantization valve |
| [docs/tools-redesign.md](./docs/tools-redesign.md) | The four tool types and the native-catalog sync rule ("code declares, the database reflects") |
| [docs/ocr-redesign.md](./docs/ocr-redesign.md) | OCR as configuration: JSON-Schema extractors, taxonomy, worker execution, confidence gating |
| [docs/v1-lessons.md](./docs/v1-lessons.md) | Why v1 failed at config-in-code, and the four platform rules v2 follows |
| [docs/DECISIONS-PENDING.md](./docs/DECISIONS-PENDING.md) | Decision log: reversible choices taken, open questions, and what is deliberately not built yet |
| [frontend/INTEGRATION-BACKLOG.md](./frontend/INTEGRATION-BACKLOG.md) | Frontend↔backend integration status: what is wired, contract-blocked, or pending |

## Current status (2026-07-11)

Working end to end: agents CRUD + versioned prompts, tools (HTTP/expression/native/MCP) with audited executions, agent chat with SSE streaming + tool use + per-call cost tracing, RAG knowledge bases (async ingestion, hybrid search, agentic `kb.search`), OCR extractors run by the worker, auth/RBAC with orgs and invitations, global audit feed.

Known gaps are tracked in [DECISIONS-PENDING](./docs/DECISIONS-PENDING.md) (secrets resolver, channel webhook ingestion, chat checkpointing) and [INTEGRATION-BACKLOG](./frontend/INTEGRATION-BACKLOG.md) (dashboard metrics still mocked, organization/workspace settings views not yet wired to the real endpoints, agent capabilities UI).
