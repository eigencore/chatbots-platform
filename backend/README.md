# Chatbots Platform Backend

Minimal Go backend for `chatbots-platform`.

## Stack

- Go `net/http`
- `log/slog` JSON logs
- Postgres via `pgxpool`
- Cloud Run compatible HTTP server

## Configuration

| Variable | Default | Required | Description |
| --- | --- | --- | --- |
| `PORT` | `8080` | No | HTTP listen port. Cloud Run provides this. |
| `APP_ENV` | `development` | No | Runtime environment label. |
| `LOG_LEVEL` | `info` | No | `debug`, `info`, `warn`, or `error`. |
| `DATABASE_URL` | empty | No | Postgres connection string. Required for `/readyz` to pass. |
| `DB_MAX_CONNS` | `5` | No | Maximum Postgres pool connections. |
| `DB_STATEMENT_TIMEOUT_MS` | `10000` | No | Per-query `statement_timeout` set on every connection. |
| `HTTP_REQUEST_TIMEOUT_MS` | `15000` | No | Per-request context timeout (api). |
| `HTTP_WRITE_TIMEOUT_MS` | `30000` | No | `http.Server` WriteTimeout (api). Chat SSE responses clear it per-request. |
| `CHAT_STREAM_TIMEOUT_MS` | `300000` | No | Max wall-clock for one chat SSE stream (exempt from the request timeout). |
| `PROMPT_GIT_REPO_PATH` | `./data/prompt-git` | No | Local Git mirror path for prompt audit history. |
| `AUTH_MODE` | `disabled` | No | `disabled` (interim X-Actor-* headers) or `required` (sessions + RBAC on every `/api/v1` route). |
| `AUTH_ALLOW_OPEN_SIGNUP` | `false` | No | Allow `POST /auth/register` after the first (bootstrap) user. Invitations are the normal path. |
| `CORS_ALLOWED_ORIGINS` | empty | No | Comma-separated origins allowed with credentials. Empty = `*` without credentials (pre-auth behavior). |
| `QUEUE_DRIVER` | `postgres` | No | `postgres` (local dev) or `cloudtasks` (prod, not implemented yet). |
| `QUEUE_VISIBILITY_TIMEOUT_MS` | `600000` | No | Running tasks older than this are reclaimed (crashed worker). |
| `WORKER_CONCURRENCY` | `4` | No | Max tasks processed concurrently by one worker instance. |
| `WORKER_POLL_INTERVAL_MS` | `1000` | No | Queue poll interval when idle (worker). |

## Commands

From the repository root:

```sh
docker compose up --build
```

This starts local PostgreSQL 18 with the [pgvector](https://github.com/pgvector/pgvector) extension (`pgvector/pgvector:pg18`, required by the RAG layer), runs database migrations via the `migrate` service ([golang-migrate](https://github.com/golang-migrate/migrate)), and then starts the backend. See `migrations/README.md` for migration conventions and manual commands.

> Upgrading from the previous `postgres:18.4-alpine` image? Reset the volume once (`docker compose down -v`) — the pgvector image is Debian-based and text collations differ from Alpine/musl.

For the worker to execute OCR runs against real LLM providers, copy `../.env.example` to `../.env` (git-ignored) and fill in the provider API keys — docker compose injects them into the worker automatically.

PostgreSQL 18+ Docker images expect the persistent volume at `/var/lib/postgresql`, not `/var/lib/postgresql/data`, so the compose file uses the 18-compatible mount layout.

Reset local data and re-run migrations from scratch:

```sh
docker compose down -v
docker compose up --build
```

Backend-only commands from `backend/`:

```sh
go test ./...
go run ./cmd/api      # control plane (CRUD, catalogs, webhook ingestion)
go run ./cmd/worker   # data plane (queue consumer: OCR runs, agent turns)
```

The worker consumes `queue_tasks` (Postgres driver) with bounded concurrency, exponential-backoff retries, and dead-lettering. Golden rule for worker handlers: never hold a DB connection across an LLM/external call.

Repository tests run against the docker-compose Postgres and are skipped unless `TEST_DATABASE_URL` is set:

```sh
TEST_DATABASE_URL='postgres://chatbots:chatbots@localhost:5432/chatbots_platform?sslmode=disable' go test ./...
```

Apply migrations manually (outside docker compose):

```sh
migrate -path migrations -database "$DATABASE_URL" up
```

Health checks:

```sh
curl http://localhost:8080/healthz
curl http://localhost:8080/readyz
```

When running through Docker Compose, the backend is exposed on host port `18080` to avoid conflicts with other local services:

```sh
curl http://localhost:18080/healthz
curl http://localhost:18080/readyz
```

LLM catalog:

```sh
curl http://localhost:8080/api/v1/llm/providers
curl http://localhost:8080/api/v1/llm/models
```

## Current Scope

The full endpoint catalog with request/response shapes lives in `../docs/api-contracts.md` (the frontend's source of truth). Implemented domains:

- auth: local email+password (argon2id) behind a pluggable `IdentityProvider`, server-side sessions (cookie + Bearer), organizations/members/invitations, org-role RBAC enforced when `AUTH_MODE=required`
- health (`/healthz`, `/readyz`) and the static LLM catalog (`/api/v1/llm/*`)
- agents, tools, prompts, skills, channels, contacts — full CRUD under `/api/v1/*`
- MCP servers (official `modelcontextprotocol/go-sdk`): CRUD + `POST /{id}/test` (connect/initialize health check) + `POST /{id}/discover` (tools/list → catalog tools with `invocationType: "mcp"`, re-discover updates/disables); streamable HTTP + SSE transports (stdio deliberately unsupported); MCP tools execute through `toolexec` into `tool_runs` like every other type
- knowledge bases (RAG per `../docs/rag-design.md`): per-KB embedding/chunking config, async document ingestion in the worker (`kb.ingest_document`: parse → chunk → embed ≤100/batch → atomic replace; re-embed sweep on model change), and `POST /api/v1/knowledge-bases/{id}/search` — hybrid pgvector HNSW + FTS with RRF fusion
- AI chat: conversations + SSE streaming (`POST /api/v1/conversations/{id}/messages`) running the agent loop — model from the agent version, prompt by `promptRef`, tools from `agent_capabilities` executed through `toolexec` — against Anthropic/OpenAI/Google with per-call `llm_calls` tracing (tokens, latency, USD cost from `model_prices`)
- OCR: extractors, bindings, runs (executed asynchronously by the worker with provider fallback, token/latency/USD-cost metrics), taxonomy classes
- global audit feed (`GET /api/v1/audit-events`), fed by domain mutations
- background jobs via `cmd/worker` (Postgres-backed queue; Cloud Tasks planned for prod)

Domain model notes live in `docs/domain-model.md`.

Not implemented yet:

- channel webhook ingestion
