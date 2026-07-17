# Chatbots Platform

Multi-tenant platform for building and operating conversational AI agents. The platform connects to external services (BNPL, e-commerce, CRM, etc.) via AI agents that use tools to resolve customer issues.

## Current state

The Go backend has been removed and will be rebuilt from scratch. What exists today:

- **`frontend/`** — React 19 + TanStack Router/Query + Tailwind CSS 4 (Bun). Full dashboard UI with auth bypass for dev.
- **`mock-server/`** — Standalone BNPL mock server (Hono + Bun + Zod). 50 synthetic users with realistic data and 15 anomaly scenarios. Simulates an external system whose endpoints the AI agents will consume.
- **`backend/`** — Empty. Will be rebuilt.
- **`docs/`** — Design docs (architecture, RAG, tools, OCR, v1 lessons). Most are language-agnostic and remain valid blueprints for the rebuild.
- **`deploy/gcp/`** — GCP provisioning scripts. Paused until the new backend exists.

## Repository layout

```
frontend/     React 19 + Vite + TanStack + Tailwind 4 (bun)
mock-server/  BNPL mock server — Hono + Bun + Zod (port 3001)
backend/      TBD — to be rebuilt
docs/         design docs (architecture, RAG, tools, OCR, v1 lessons)
deploy/gcp/   GCP infra scripts (paused)
```

## Quickstart (dev)

Prerequisites: [bun](https://bun.sh), Docker (for Postgres).

```bash
# 1. Start Postgres (pgvector)
docker compose up -d postgres

# 2. Start the mock server
cd mock-server && bun install && bun run dev    # → http://localhost:3001

# 3. Start the frontend
cd frontend && bun install && bun run dev        # → http://localhost:5173
```

**Auth bypass:** Set `VITE_AUTH_MODE=mock` in `frontend/.env` to skip the Go backend login. The frontend uses a fixed mock identity. Without this flag, the frontend will try to reach the (now-deleted) backend and fail.

**Mock debug view:** Once both servers are running, navigate to `/dashboard/.../mock-debug` to browse all 50 synthetic BNPL users, their data, and scenario tags.

## Documentation index

| Doc | What it covers |
|---|---|
| [docs/architecture.md](./docs/architecture.md) | v2 infrastructure design: service topology, multi-tenancy rules, async/backpressure, deployment posture |
| [docs/frontend-views.md](./docs/frontend-views.md) | Frontend route tree and view descriptions |
| [docs/rag-design.md](./docs/rag-design.md) | pgvector strategy: halfvec + HNSW, hybrid FTS+semantic search with RRF, quantization valve |
| [docs/tools-redesign.md](./docs/tools-redesign.md) | The four tool types and the native-catalog sync rule |
| [docs/ocr-redesign.md](./docs/ocr-redesign.md) | OCR as configuration: JSON-Schema extractors, taxonomy, worker execution |
| [docs/v1-lessons.md](./docs/v1-lessons.md) | Why v1 failed at config-in-code, and the four platform rules v2 follows |
| [docs/deploy-gcp.md](./docs/deploy-gcp.md) | GCP runbook (paused — pending backend rebuild) |
| [mock-server/API.md](./mock-server/API.md) | BNPL mock server API reference — all endpoints, data models, scenarios |
| [mock-server/README.md](./mock-server/README.md) | Mock server setup and scenario catalog |
