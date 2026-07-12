#!/usr/bin/env bash
# 01 — Enable the GCP APIs the platform needs. Idempotent: enabling an
# already-enabled API is a no-op.
#
# Usage: PROJECT_ID=my-project ./01-enable-apis.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

APIS=(
  run.googleapis.com               # Cloud Run: api + worker services, migrate job
  sqladmin.googleapis.com          # Cloud SQL: Postgres + connector from Cloud Run
  cloudtasks.googleapis.com        # Cloud Tasks: the async queue (one per task kind)
  secretmanager.googleapis.com     # Secret Manager: DATABASE_URL + LLM API keys
  artifactregistry.googleapis.com  # Artifact Registry: docker images
  # Needed by CI (Workload Identity Federation, .github/workflows/deploy.yml):
  iamcredentials.googleapis.com
  sts.googleapis.com
)

log "Enabling ${#APIS[@]} APIs on ${PROJECT_ID}"
gcloud services enable "${APIS[@]}" --project="${PROJECT_ID}"
log "Done. Enabled services:"
gcloud services list --enabled --project="${PROJECT_ID}" \
  --filter="config.name:(run.googleapis.com OR sqladmin.googleapis.com OR cloudtasks.googleapis.com OR secretmanager.googleapis.com OR artifactregistry.googleapis.com)" \
  --format='value(config.name)'
