#!/usr/bin/env bash
# shellcheck disable=SC2034  # variables are consumed by the sourcing scripts
# Shared variables and helpers for the deploy/gcp scripts. Every script
# sources this file; nothing here talks to GCP.
#
# Required (export before running any script):
#   PROJECT_ID   GCP project to deploy into
# Optional:
#   REGION       default us-central1
#   DOMAIN       apex domain (e.g. example.com) — required only by 07/08
#
# Everything else derives from those so the whole stack stays consistent.

set -euo pipefail

: "${PROJECT_ID:?export PROJECT_ID=<your-gcp-project> first}"
REGION="${REGION:-us-central1}"
DOMAIN="${DOMAIN:-}"

# ── Artifact Registry ────────────────────────────────────────────────────────
AR_REPO="${AR_REPO:-chatbots}"
AR_HOST="${REGION}-docker.pkg.dev"
IMAGE_BACKEND="${AR_HOST}/${PROJECT_ID}/${AR_REPO}/backend"
IMAGE_MIGRATE="${AR_HOST}/${PROJECT_ID}/${AR_REPO}/migrate"

# ── Cloud SQL ────────────────────────────────────────────────────────────────
SQL_INSTANCE="${SQL_INSTANCE:-chatbots-pg}"
DB_NAME="${DB_NAME:-chatbots_platform}"
DB_USER="${DB_USER:-chatbots}"
SQL_CONNECTION_NAME="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}"

# ── Cloud Run services ───────────────────────────────────────────────────────
SERVICE_API="${SERVICE_API:-chatbots-api}"
SERVICE_WORKER="${SERVICE_WORKER:-chatbots-worker}"
JOB_MIGRATE="${JOB_MIGRATE:-chatbots-migrate}"

# ── Service accounts (least privilege, one per role) ─────────────────────────
SA_API="chatbots-api@${PROJECT_ID}.iam.gserviceaccount.com"
SA_WORKER="chatbots-worker@${PROJECT_ID}.iam.gserviceaccount.com"
# Signs the OIDC token Cloud Tasks attaches to each push; the worker only
# accepts tokens from this account (CLOUD_TASKS_SERVICE_ACCOUNT).
SA_TASKS="chatbots-tasks@${PROJECT_ID}.iam.gserviceaccount.com"

# ── Cloud Tasks ──────────────────────────────────────────────────────────────
# Queue names must match queue.QueueID in the backend: <prefix>-<kind with
# "." and "_" mapped to "-">. One queue per kind (see 05-queues.sh).
QUEUE_PREFIX="${QUEUE_PREFIX:-chatbots}"
TASK_KINDS=("kb.ingest_document" "kb.reembed" "ocr.run")

queue_id() { # queue_id <kind>
  local kind="$1"
  echo "${QUEUE_PREFIX}-${kind//./-}" | tr '_' '-'
}

# Deterministic Cloud Run URL (available since 2022): computable before the
# first deploy, which breaks the worker-URL chicken-and-egg in 06-deploy.sh.
project_number() {
  gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)'
}

worker_url() {
  echo "https://${SERVICE_WORKER}-$(project_number).${REGION}.run.app"
}

log() { echo ">>> $*"; }
