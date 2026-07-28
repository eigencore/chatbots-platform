# Chatbots Platform

Multi-tenant platform for building and operating conversational AI agents. The platform connects to external services (BNPL, e-commerce, CRM, etc.) via AI agents that use tools to resolve customer issues.

## Current state

The Go backend has been removed. It is being rebuilt as `agent-service`
(Python/FastAPI). What exists today:

- **`agent-service/`** — Customer-support AI agent (FastAPI, async, `uv`). Owns the chat loop (`agent/`) and its FastAPI transport (`service/`). See `agent-service/CLAUDE.md` for the operating contract.
- **`frontend/`** — React 19 + TanStack Router/Query + Tailwind CSS 4 (Bun). Full dashboard UI with auth bypass for dev.
- **`mock-server/`** — Standalone BNPL mock server (Hono + Bun + Zod). 50 synthetic users with realistic data and 15 anomaly scenarios. Simulates an external system whose endpoints the AI agents consume as tools.
- **`backend/`** — Empty. Legacy Go backend, retired.
- **`docs/`** — Design docs (architecture, RAG, tools, OCR, v1 lessons). Most are language-agnostic and remain valid blueprints for the rebuild.
- **`deploy/gcp/`** — GCP provisioning scripts. Paused until `agent-service` is deploy-ready.

## Repository layout

```
agent-service/  Customer-support AI agent — FastAPI + uv (port 8000)
frontend/       React 19 + Vite + TanStack + Tailwind 4 (bun, port 5173)
mock-server/    BNPL mock server — Hono + Bun + Zod (port 3001)
backend/        Empty — legacy Go backend, retired
docs/           design docs (architecture, RAG, tools, OCR, v1 lessons)
deploy/gcp/     GCP infra scripts (paused)
```

## Quickstart (dev)

Prerequisites: Docker.

```bash
cp .env.example .env                              # root: LLM API keys
cp agent-service/.env.example agent-service/.env  # fill in ANTHROPIC_API_KEY
cp frontend/.env.example frontend/.env

docker compose up -d --build
```

This brings up all four services on one Docker network:

| Service | URL | Notes |
|---|---|---|
| `postgres` | localhost:5432 | pgvector, healthchecked |
| `mock-server` | http://localhost:3001 | BNPL mock (Hono + Bun) |
| `agent-service` | http://localhost:8000 | FastAPI, `/docs` in dev |
| `frontend` | http://localhost:5173 | Vite dev server |

Dev images bind-mount each service's source and hot-reload (`uvicorn --reload`,
`bun --watch`, Vite HMR) — no rebuild needed for code changes. Rebuild only
when a `Dockerfile`/`package.json`/`pyproject.toml`/lockfile changes:

```bash
docker compose up -d --build <service>
```

**Auth bypass:** `VITE_AUTH_MODE=mock` in `frontend/.env` skips backend login.
The frontend uses a fixed mock identity. Without this flag, the frontend will
try to reach the (now-deleted) Go backend and fail.

**Mock debug view:** Once both servers are running, navigate to `/dashboard/.../mock-debug` to browse all 50 synthetic BNPL users, their data, and scenario tags.

## Docker — everyday commands

Everything runs through `docker compose`; no local Bun/uv/Postgres install is
required for dev. All commands below run from the repo root.

| Command | What it does |
|---|---|
| `docker compose up -d --build` | Build (if needed) and start all 4 services in the background |
| `docker compose up` | Same, but attached — logs from all services stream to your terminal |
| `docker compose ps` | List running services, ports, health status |
| `docker compose logs -f` | Tail logs from all services |
| `docker compose logs -f agent-service` | Tail logs from one service (`frontend`, `mock-server`, `postgres` also work) |
| `docker compose restart agent-service` | Restart one service (e.g. after an env var change) |
| `docker compose up -d --build agent-service` | Rebuild and recreate just one service (deps changed) |
| `docker compose exec agent-service uv run pytest` | Run a command inside a running service's container |
| `docker compose down` | Stop and remove containers (Postgres data persists in its named volume) |
| `docker compose down -v` | Same, **and delete all data** (Postgres, node_modules/.venv caches) — full reset |

**What each service is / needs:**

- **`postgres`** — pgvector-enabled Postgres. No app currently reads/writes it (agent-service's DB wiring is scaffolded but unused); it's up so it's ready when that lands. Data persists in the `postgres_data` volume.
- **`mock-server`** — no config needed, seeds its synthetic dataset on boot.
- **`agent-service`** — needs `ANTHROPIC_API_KEY` in `agent-service/.env` (real LLM calls, e.g. via the frontend's AI Chat, will fail without it). `/healthz` works regardless.
- **`frontend`** — needs `VITE_AUTH_MODE=mock` in `frontend/.env` for dev without a real backend session.

**Hot reload:** source is bind-mounted into each container, so editing files on
the host is reflected live — `uvicorn --reload` (agent-service), `bun --watch`
(mock-server), Vite HMR (frontend). You only need to rebuild
(`--build`) when a `Dockerfile`, `package.json`/`bun.lock`, or
`pyproject.toml`/`uv.lock` changes.

These are **dev-only images** (hot-reload, dev dependencies installed).
Production images (multi-stage, slim, non-root) are a separate, later effort.

## Documentation index

| Doc | What it covers |
|---|---|
| [docs/roadmap.md](./docs/roadmap.md) | Project direction by phase — where we are, where we're going, the single-tenant → multi-tenant hinge |
| [docs/architecture.md](./docs/architecture.md) | v2 infrastructure design: service topology, multi-tenancy rules, async/backpressure, deployment posture |
| [docs/frontend-views.md](./docs/frontend-views.md) | Frontend route tree and view descriptions |
| [docs/rag-design.md](./docs/rag-design.md) | pgvector strategy: halfvec + HNSW, hybrid FTS+semantic search with RRF, quantization valve |
| [docs/tools-redesign.md](./docs/tools-redesign.md) | The four tool types and the native-catalog sync rule |
| [docs/ocr-redesign.md](./docs/ocr-redesign.md) | OCR as configuration: JSON-Schema extractors, taxonomy, worker execution |
| [docs/v1-lessons.md](./docs/v1-lessons.md) | Why v1 failed at config-in-code, and the four platform rules v2 follows |
| [docs/deploy-gcp.md](./docs/deploy-gcp.md) | GCP runbook (paused — pending backend rebuild) |
| [mock-server/API.md](./mock-server/API.md) | BNPL mock server API reference — all endpoints, data models, scenarios |
| [mock-server/README.md](./mock-server/README.md) | Mock server setup and scenario catalog |
