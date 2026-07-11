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
| `PROMPT_GIT_REPO_PATH` | `./data/prompt-git` | No | Local Git mirror path for prompt audit history. |

## Commands

From the repository root:

```sh
docker compose up --build
```

This starts local PostgreSQL 18.4, matching the current Cloud SQL for PostgreSQL default major/minor version, and the backend. On first Postgres volume creation, Docker applies SQL files from `migrations/` automatically.

PostgreSQL 18+ Docker images expect the persistent volume at `/var/lib/postgresql`, not `/var/lib/postgresql/data`, so the compose file uses the 18-compatible mount layout.

Reset local data and re-run init SQL:

```sh
docker compose down -v
docker compose up --build
```

Backend-only commands from `backend/`:

```sh
go test ./...
go run ./cmd/api
```

Apply the current SQL schema manually until a migration runner is selected:

```sh
psql "$DATABASE_URL" -f migrations/000001_initial_domain.sql
psql "$DATABASE_URL" -f migrations/000002_prompts_git_audit.sql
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

- migration runner
- auth
- background jobs
- webhooks
- agent execution
