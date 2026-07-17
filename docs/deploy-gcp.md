> **⚠ PAUSED — 2026-07-17.** The Go backend has been removed and will be rebuilt from scratch. The deploy scripts under `deploy/gcp/` that build the backend image (`06-deploy.sh`, `Dockerfile.migrate`) and configure task queues (`05-queues.sh`, `lib.sh`) are broken until the new backend exists. The GCP infra scripts (`01`–`04`, `07`–`08`) and the topology below remain valid as a reference for the rebuild.

# Deploying to GCP (Cloud Run + Cloud Tasks + Cloud SQL)

Runbook for the production topology described in [architecture.md](./architecture.md) §3–§5:

```
                    ┌────────────────────┐
  app.<domain> ───▶ │ Firebase Hosting   │  (static SPA, CDN)
                    └────────────────────┘
                    ┌────────────────────┐     ┌───────────────┐
  api.<domain> ───▶ │ Cloud Run: api     │ ──▶ │ Cloud SQL     │
                    │ (public, min=1)    │     │ Postgres 17   │
                    └─────────┬──────────┘     │ + pgvector    │
                     enqueue  │                └───────▲───────┘
                    ┌─────────▼──────────┐             │
                    │ Cloud Tasks        │             │
                    │ (1 queue per kind) │             │
                    └─────────┬──────────┘             │
                     OIDC push│                        │
                    ┌─────────▼──────────┐             │
                    │ Cloud Run: worker  │ ────────────┘
                    │ (internal, min=0)  │
                    └────────────────────┘
```

One backend image, two services. The api enqueues (`QUEUE_DRIVER=cloudtasks` writes the `queue_tasks` row **and** creates the Cloud Tasks task); Cloud Tasks pushes each delivery to the worker's `/internal/tasks/execute` with an OIDC token; the worker verifies the token, runs the handler, and settles the DB row. Retries/backoff live in the queue configuration, and the per-queue `max_concurrent_dispatches` is the hard backpressure v1 lacked.

Local development is untouched: `QUEUE_DRIVER=postgres` (polling) remains the default and `docker compose up` works exactly as before.

## Prerequisites

- A GCP project with billing enabled; `gcloud` authenticated (`gcloud auth login`) with Owner or equivalent on that project.
- Docker locally (image builds), `psql` (pgvector check in script 03).
- For the frontend: [bun](https://bun.sh) and `firebase-tools` (`bun add -g firebase-tools`), Firebase enabled on the project (one click in console.firebase.google.com).
- A domain you control, verified in Google Search Console (needed by script 07).

Everything is parameterized by environment variables; nothing is hardcoded:

```bash
export PROJECT_ID=my-project
export REGION=us-central1      # optional, default us-central1
export DOMAIN=example.com      # needed by 06 (CORS), 07 and 08
```

## First deploy — run the scripts in order

```bash
cd deploy/gcp
./01-enable-apis.sh          # run, sqladmin, cloudtasks, secretmanager, artifactregistry (+ WIF)
./02-artifact-registry.sh    # docker repo + local docker auth
./03-cloud-sql.sh            # Postgres 17 instance, db, user — FAILS HARD if pgvector < 0.8
DATABASE_URL='postgres://chatbots:<PASSWORD>@/chatbots_platform?host=/cloudsql/'"$PROJECT_ID:$REGION"':chatbots-pg&sslmode=disable' \
ANTHROPIC_API_KEY=... OPENAI_API_KEY=... GOOGLE_API_KEY=... \
./04-secrets.sh              # or run bare and paste values at the prompts
./05-queues.sh               # one queue per task kind, conservative caps
./06-deploy.sh               # SAs/IAM + build/push + migrate job + deploy worker & api
./07-domain.sh               # api.<domain> mapping + the DNS records to create
./08-frontend.sh             # build with VITE_API_BASE_URL + Firebase Hosting deploy
```

All scripts are idempotent — re-running is safe and is the normal way to change configuration (queue caps, service env vars, instance tier).

Notes worth knowing before the first run:

- **03** prints the generated DB password **once**; feed it into 04 immediately.
- **06** derives the worker URL deterministically (`https://chatbots-worker-<project-number>.<region>.run.app`) so the OIDC audience is known before the first deploy.
- **06** owns *all* service configuration (env vars, secrets, scaling). CI only swaps images, so a config change is always an edit to `06-deploy.sh`, re-run — never a console tweak that CI later silently reverts.
- The api runs with `APP_ENV=production` (session cookie gets `Secure`), `TRUST_PROXY_HEADERS=true` (Cloud Run's front end sets a legitimate `X-Forwarded-For`) and `CORS_ALLOWED_ORIGINS=https://app.<domain>` — `app.*` and `api.*` are same-site, so the `SameSite=Lax` cookie works without third-party-cookie tricks.
- The prompt git mirror (`PROMPT_GIT_REPO_PATH`) lives on the Cloud Run instance filesystem, which is **ephemeral**. That is fine: Postgres is the source of truth for prompts; the mirror regenerates.

## Continuous deploys (CI)

`.github/workflows/deploy.yml` deploys on push to `main`:

- `backend/**` or `deploy/gcp/**` changed → build image → push → **migrations job** (`chatbots-migrate`, aborts the deploy on failure) → deploy `chatbots-api` and `chatbots-worker`.
- `frontend/**` changed → build with `VITE_API_BASE_URL=https://api.<domain>` → Firebase Hosting.

Auth is Workload Identity Federation — no JSON keys. Configure repo **variables**: `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `APP_DOMAIN`. The WIF pool/provider and deploy SA are the one piece not scripted here (org-specific); the workflow header lists the exact roles the deploy SA needs.

## Rotating secrets

```bash
# 1. Add a new version (repeat for any of the four secrets)
ANTHROPIC_API_KEY=sk-new... ./04-secrets.sh

# 2. Services read :latest at REVISION START, not live — roll both:
gcloud run services update chatbots-api    --project $PROJECT_ID --region $REGION --update-labels rotated=$(date +%s)
gcloud run services update chatbots-worker --project $PROJECT_ID --region $REGION --update-labels rotated=$(date +%s)

# 3. Disable the old version once the new revisions are serving
gcloud secrets versions list chatbots-anthropic-api-key --project $PROJECT_ID
gcloud secrets versions disable <N> --secret chatbots-anthropic-api-key --project $PROJECT_ID
```

For the DB password: `gcloud sql users set-password chatbots --instance=chatbots-pg --password=...`, then rotate the `chatbots-database-url` secret with the new URL and roll the services. Expect a brief window of connection errors between the two steps; do it in a quiet hour.

## Logs

```bash
# Tail one service
gcloud beta run services logs tail chatbots-api    --project $PROJECT_ID --region $REGION
gcloud beta run services logs tail chatbots-worker --project $PROJECT_ID --region $REGION

# Errors across both, last hour
gcloud logging read 'resource.type="cloud_run_revision" severity>=ERROR timestamp>="-1h"' \
  --project $PROJECT_ID --format='value(timestamp, resource.labels.service_name, textPayload, jsonPayload.msg)'

# One task end-to-end: logs are structured JSON with taskId
gcloud logging read 'jsonPayload.taskId="task_..."' --project $PROJECT_ID

# Migration job runs
gcloud run jobs executions list --job chatbots-migrate --project $PROJECT_ID --region $REGION
```

## Rollback

Cloud Run keeps every revision; rollback is a traffic flip, no rebuild:

```bash
gcloud run revisions list --service chatbots-api --project $PROJECT_ID --region $REGION
gcloud run services update-traffic chatbots-api \
  --project $PROJECT_ID --region $REGION \
  --to-revisions chatbots-api-00042-abc=100
```

Same for `chatbots-worker`. Caveats:

- **Migrations don't roll back automatically.** If the bad deploy included a migration, decide first: roll the code back only if the old code works against the new schema; otherwise run the down migration deliberately.
- After verifying, return traffic to `--to-latest` so future deploys serve immediately.

## Stuck queue playbook

Symptom: tasks sit `queued` in the DB and nothing processes.

1. **Is the queue paused / backed up?**
   ```bash
   gcloud tasks queues describe chatbots-ocr-run --location $REGION --project $PROJECT_ID
   gcloud tasks queues list --location $REGION --project $PROJECT_ID
   ```
   `state: PAUSED` → `gcloud tasks queues resume <queue> --location $REGION`.
2. **Is the worker rejecting deliveries?** Tail worker logs. A wall of `401` means OIDC misconfig — check `CLOUD_TASKS_SERVICE_ACCOUNT` matches the SA in the queue tasks, and that the tasks SA still has `roles/run.invoker` on the worker.
3. **DB says queued but Cloud Tasks has nothing** (a `CreateTask` failed after the row was written, or queues were purged):
   ```sql
   SELECT id, kind, status, attempts, last_error, created_at
   FROM queue_tasks
   WHERE status='queued' AND created_at < NOW() - interval '15 minutes'
   ORDER BY created_at;
   ```
   Re-dispatch by re-enqueueing from the product surface (documents: re-ingest; OCR: new run), or clean up rows that no longer matter. The Cloud Tasks task name equals the task ID, so re-enqueues never double-dispatch.
4. **Dead letters** (`status='dead_lettered'`): read `last_error`, fix the cause, re-trigger from the product surface. Dead-lettered rows are terminal by design — nothing silently retries them (v1 lesson).
5. **Emergency stop** of one workload: `gcloud tasks queues pause chatbots-kb-reembed --location $REGION` — the DB keeps accepting enqueues; deliveries resume on `resume`.

## Estimated monthly cost (us-central1, low traffic)

| Piece | Sizing | ~USD/mo |
|---|---|---|
| Cloud SQL `db-g1-small` (zonal) | 1 shared vCPU, 1.7 GB, 10 GB SSD | 35–40 |
| Cloud Run api | min-instances=1, 512 MB (the always-on floor dominates) | 15–20 |
| Cloud Run worker | min-instances=0, pay per task execution | 0–5 |
| Cloud Run migrate job | seconds per deploy | ~0 |
| Cloud Tasks | first 1M operations free | ~0 |
| Secret Manager | 4 secrets, per-10k-access pricing | <1 |
| Artifact Registry | a few GB of images | 1–2 |
| Firebase Hosting | 10 GB storage / 360 MB-day transfer free tier | 0 |
| **Total** | | **~55–70** |

The two knobs that matter later: Cloud SQL HA (`AVAILABILITY=REGIONAL` doubles the instance cost — flip it before real tenants) and api `min-instances`. LLM API spend is separate and tracked per call in `llm_calls`.
