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
| `HTTP_WRITE_TIMEOUT_MS` | `30000` | No | `http.Server` WriteTimeout (api). |
| `PROMPT_GIT_REPO_PATH` | `./data/prompt-git` | No | Local Git mirror path for prompt audit history. |
| `QUEUE_DRIVER` | `postgres` | No | `postgres` (local dev) or `cloudtasks` (prod, not implemented yet). |
| `QUEUE_VISIBILITY_TIMEOUT_MS` | `600000` | No | Running tasks older than this are reclaimed (crashed worker). |
| `WORKER_CONCURRENCY` | `4` | No | Max tasks processed concurrently by one worker instance. |
| `WORKER_POLL_INTERVAL_MS` | `1000` | No | Queue poll interval when idle (worker). |

## Commands

From the repository root:

```sh
docker compose up --build
```

This starts local PostgreSQL 18.4 (matching the current Cloud SQL for PostgreSQL default major/minor version), runs database migrations via the `migrate` service ([golang-migrate](https://github.com/golang-migrate/migrate)), and then starts the backend. See `migrations/README.md` for migration conventions and manual commands.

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

Implemented:

- `/healthz`
- `/readyz`
- static `/api/v1/llm/providers`
- static `/api/v1/llm/models`
- `GET /api/v1/agents`
- `POST /api/v1/agents`
- `GET /api/v1/agents/{id}`
- `GET /api/v1/tools`
- `POST /api/v1/tools`
- `GET /api/v1/tools/{id}`
- `GET /api/v1/ocr/extractors`
- `POST /api/v1/ocr/extractors`
- `GET /api/v1/ocr/extractors/{id}`
- `GET /api/v1/ocr/bindings`
- `POST /api/v1/ocr/bindings`
- `GET /api/v1/ocr/runs`
- `POST /api/v1/ocr/runs`
- `GET /api/v1/prompts`
- `POST /api/v1/prompts`
- `GET /api/v1/prompts/{id}`
- `PATCH /api/v1/prompts/{id}`
- `DELETE /api/v1/prompts/{id}`
- `GET /api/v1/prompts/{id}/versions`
- `GET /api/v1/prompts/{id}/audit`

Domain model notes live in `docs/domain-model.md`.

Not implemented yet:

- auth
- background jobs
- webhooks
- agent execution
