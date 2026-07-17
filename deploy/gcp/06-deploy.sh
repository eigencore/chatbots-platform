#!/usr/bin/env bash
# ⚠ PAUSED: backend/ was removed and will be rebuilt. This script builds
# from ./backend and deploys Go binaries — it will fail until the new
# backend ships. Update when the new backend's build/deploy is defined.
#
# 06 — Build the backend image, run migrations, and deploy the two Cloud Run
# services (one image, two entrypoints — architecture.md §3):
#
#   api    — public control plane + chat SSE. Secrets as env, Cloud SQL
#            connector, request timeout sized to CHAT_STREAM_TIMEOUT_MS.
#   worker — private data plane. Ingress internal, no unauthenticated
#            access; only Cloud Tasks (OIDC, chatbots-tasks SA) can call it.
#
# Order inside this script: service accounts/IAM (first run only) → build &
# push → migrate job (runs BEFORE the services move to the new image) →
# deploy worker → deploy api.
#
# Idempotent: SA/IAM steps are no-ops when already applied; deploys create a
# new revision each run.
#
# Usage:
#   PROJECT_ID=my-project DOMAIN=example.com ./06-deploy.sh          # DOMAIN optional
#   IMAGE_TAG=abc123 ./06-deploy.sh                                  # default: git SHA

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

IMAGE_TAG="${IMAGE_TAG:-$(git -C "${REPO_ROOT}" rev-parse --short HEAD)}"
WORKER_URL="$(worker_url)"
PROJECT_NUMBER="$(project_number)"

# CHAT_STREAM_TIMEOUT_MS must fit inside the api service request timeout or
# Cloud Run kills the SSE stream mid-answer. 300s stream + 20s margin.
CHAT_STREAM_TIMEOUT_MS=300000
API_REQUEST_TIMEOUT=320

# Must match max_attempts in 05-queues.sh (the worker dead-letters the DB row
# on the delivery it knows to be the last one).
CLOUD_TASKS_MAX_ATTEMPTS=5

# ── 1. Service accounts + IAM (least privilege, one SA per role) ─────────────
ensure_sa() { # ensure_sa <account-id> <display-name>
  if ! gcloud iam service-accounts describe "$1@${PROJECT_ID}.iam.gserviceaccount.com" \
    --project="${PROJECT_ID}" >/dev/null 2>&1; then
    log "Creating service account $1"
    gcloud iam service-accounts create "$1" \
      --project="${PROJECT_ID}" --display-name="$2"
  fi
}

grant_project_role() { # grant_project_role <sa-email> <role>
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:$1" --role="$2" --condition=None --quiet >/dev/null
}

grant_secret_access() { # grant_secret_access <sa-email> <secret>...
  local sa="$1"; shift
  for secret in "$@"; do
    gcloud secrets add-iam-policy-binding "${secret}" \
      --project="${PROJECT_ID}" \
      --member="serviceAccount:${sa}" \
      --role="roles/secretmanager.secretAccessor" --quiet >/dev/null
  done
}

log "Ensuring service accounts and IAM bindings"
ensure_sa chatbots-api "chatbots api (control plane)"
ensure_sa chatbots-worker "chatbots worker (data plane)"
ensure_sa chatbots-tasks "chatbots Cloud Tasks OIDC signer"

# api: DB + enqueue Cloud Tasks + read its secrets + mint tasks as SA_TASKS.
grant_project_role "${SA_API}" roles/cloudsql.client
grant_project_role "${SA_API}" roles/cloudtasks.enqueuer
grant_secret_access "${SA_API}" \
  chatbots-database-url chatbots-anthropic-api-key chatbots-openai-api-key chatbots-google-api-key
# Attaching an OIDC token for SA_TASKS to a task requires actAs on it.
gcloud iam service-accounts add-iam-policy-binding "${SA_TASKS}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA_API}" \
  --role=roles/iam.serviceAccountUser --quiet >/dev/null

# worker: DB + its secrets. No enqueue rights, no invoker rights.
grant_project_role "${SA_WORKER}" roles/cloudsql.client
grant_secret_access "${SA_WORKER}" \
  chatbots-database-url chatbots-anthropic-api-key chatbots-openai-api-key chatbots-google-api-key

# ── 2. Build and push (one backend image; migrate image is tiny) ─────────────
log "Building ${IMAGE_BACKEND}:${IMAGE_TAG}"
docker build -t "${IMAGE_BACKEND}:${IMAGE_TAG}" "${REPO_ROOT}/backend"
docker push "${IMAGE_BACKEND}:${IMAGE_TAG}"

log "Building ${IMAGE_MIGRATE}:${IMAGE_TAG}"
docker build -t "${IMAGE_MIGRATE}:${IMAGE_TAG}" \
  -f "${SCRIPT_DIR}/Dockerfile.migrate" "${REPO_ROOT}"
docker push "${IMAGE_MIGRATE}:${IMAGE_TAG}"

# ── 3. Migrations: Cloud Run Job, runs to completion BEFORE the deploys ─────
log "Running migrations via Cloud Run Job ${JOB_MIGRATE}"
if gcloud run jobs describe "${JOB_MIGRATE}" \
  --project="${PROJECT_ID}" --region="${REGION}" >/dev/null 2>&1; then
  gcloud run jobs update "${JOB_MIGRATE}" \
    --project="${PROJECT_ID}" --region="${REGION}" \
    --image="${IMAGE_MIGRATE}:${IMAGE_TAG}"
else
  gcloud run jobs create "${JOB_MIGRATE}" \
    --project="${PROJECT_ID}" --region="${REGION}" \
    --image="${IMAGE_MIGRATE}:${IMAGE_TAG}" \
    --service-account="${SA_WORKER}" \
    --set-cloudsql-instances="${SQL_CONNECTION_NAME}" \
    --set-secrets="DATABASE_URL=chatbots-database-url:latest" \
    --max-retries=0 \
    --task-timeout=300
fi
# --wait: abort the whole deploy if a migration fails (services keep the old
# image, which matches the old schema).
gcloud run jobs execute "${JOB_MIGRATE}" \
  --project="${PROJECT_ID}" --region="${REGION}" --wait

# ── 4. Worker (private, push-driven) ─────────────────────────────────────────
# Ingress internal: Cloud Tasks pushes count as internal traffic for Cloud
# Run, so the service is unreachable from the internet AND every request
# still needs a valid OIDC token (belt and suspenders: the app re-validates
# signer email and audience).
log "Deploying ${SERVICE_WORKER}"
gcloud run deploy "${SERVICE_WORKER}" \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --image="${IMAGE_BACKEND}:${IMAGE_TAG}" \
  --command=/app/worker \
  --service-account="${SA_WORKER}" \
  --no-allow-unauthenticated \
  --ingress=internal \
  --set-cloudsql-instances="${SQL_CONNECTION_NAME}" \
  --set-secrets="DATABASE_URL=chatbots-database-url:latest,ANTHROPIC_API_KEY=chatbots-anthropic-api-key:latest,OPENAI_API_KEY=chatbots-openai-api-key:latest,GOOGLE_API_KEY=chatbots-google-api-key:latest" \
  --set-env-vars="APP_ENV=production,LOG_LEVEL=info,QUEUE_DRIVER=cloudtasks,CLOUD_TASKS_PROJECT=${PROJECT_ID},CLOUD_TASKS_LOCATION=${REGION},CLOUD_TASKS_QUEUE_PREFIX=${QUEUE_PREFIX},CLOUD_TASKS_WORKER_URL=${WORKER_URL},CLOUD_TASKS_SERVICE_ACCOUNT=${SA_TASKS},CLOUD_TASKS_MAX_ATTEMPTS=${CLOUD_TASKS_MAX_ATTEMPTS}" \
  --memory=1Gi --cpu=1 \
  --timeout=900 \
  --concurrency=10 \
  --min-instances=0 --max-instances=5

# Only the tasks SA may invoke the worker.
gcloud run services add-iam-policy-binding "${SERVICE_WORKER}" \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --member="serviceAccount:${SA_TASKS}" \
  --role=roles/run.invoker --quiet >/dev/null

# ── 5. API (public) ──────────────────────────────────────────────────────────
CORS_ORIGINS=""
if [ -n "${DOMAIN}" ]; then
  # app.<domain> and api.<domain> are same-site: the SameSite=Lax session
  # cookie works across them; CORS pins the browser origin.
  CORS_ORIGINS="https://app.${DOMAIN}"
fi

log "Deploying ${SERVICE_API}"
gcloud run deploy "${SERVICE_API}" \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --image="${IMAGE_BACKEND}:${IMAGE_TAG}" \
  --service-account="${SA_API}" \
  --allow-unauthenticated \
  --set-cloudsql-instances="${SQL_CONNECTION_NAME}" \
  --set-secrets="DATABASE_URL=chatbots-database-url:latest,ANTHROPIC_API_KEY=chatbots-anthropic-api-key:latest,OPENAI_API_KEY=chatbots-openai-api-key:latest,GOOGLE_API_KEY=chatbots-google-api-key:latest" \
  --set-env-vars="APP_ENV=production,LOG_LEVEL=info,AUTH_MODE=required,TRUST_PROXY_HEADERS=true,CORS_ALLOWED_ORIGINS=${CORS_ORIGINS},CHAT_STREAM_TIMEOUT_MS=${CHAT_STREAM_TIMEOUT_MS},QUEUE_DRIVER=cloudtasks,CLOUD_TASKS_PROJECT=${PROJECT_ID},CLOUD_TASKS_LOCATION=${REGION},CLOUD_TASKS_QUEUE_PREFIX=${QUEUE_PREFIX},CLOUD_TASKS_WORKER_URL=${WORKER_URL},CLOUD_TASKS_SERVICE_ACCOUNT=${SA_TASKS},CLOUD_TASKS_MAX_ATTEMPTS=${CLOUD_TASKS_MAX_ATTEMPTS}" \
  --memory=512Mi --cpu=1 \
  --timeout="${API_REQUEST_TIMEOUT}" \
  --concurrency=80 \
  --min-instances=1 --max-instances=5

# Notes:
# - APP_ENV=production ⇒ session cookies get the Secure flag
#   (internal/httpapi/server.go); SameSite=Lax stays fine because app.* and
#   api.* are same-site.
# - TRUST_PROXY_HEADERS=true is safe here: Cloud Run's front end sets a
#   legitimate X-Forwarded-For; clients cannot spoof through it.
# - No session affinity needed: sessions live in Postgres, SSE streams are
#   single-request.

echo
log "Deployed:"
gcloud run services list --project="${PROJECT_ID}" --region="${REGION}" \
  --filter="metadata.name:chatbots-" --format='table(metadata.name, status.url)'
log "Worker URL used as Cloud Tasks target/audience: ${WORKER_URL} (project number ${PROJECT_NUMBER})"
