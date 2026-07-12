#!/usr/bin/env bash
# 04 — Secret Manager: DATABASE_URL + LLM provider API keys. Values are read
# from the environment or prompted interactively — NEVER hardcoded here and
# never passed as command-line arguments (argv leaks into process listings).
# Idempotent: re-running adds a new version to each secret you provide and
# skips the ones you leave empty.
#
# Usage (either style):
#   PROJECT_ID=my-project DATABASE_URL='postgres://...' ANTHROPIC_API_KEY=sk-... ./04-secrets.sh
#   PROJECT_ID=my-project ./04-secrets.sh   # prompts for each value
#
# DATABASE_URL shape (from 03-cloud-sql.sh):
#   postgres://chatbots:<PASSWORD>@/chatbots_platform?host=/cloudsql/<PROJECT:REGION:INSTANCE>&sslmode=disable

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

# secret name in GCP → env var holding the value
SECRETS=(
  "chatbots-database-url:DATABASE_URL"
  "chatbots-anthropic-api-key:ANTHROPIC_API_KEY"
  "chatbots-openai-api-key:OPENAI_API_KEY"
  "chatbots-google-api-key:GOOGLE_API_KEY"
)

upsert_secret() { # upsert_secret <name> <value>
  local name="$1" value="$2"
  if ! gcloud secrets describe "${name}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    log "Creating secret ${name}"
    gcloud secrets create "${name}" \
      --project="${PROJECT_ID}" --replication-policy=automatic
  fi
  # Value travels via stdin, not argv.
  printf '%s' "${value}" | gcloud secrets versions add "${name}" \
    --project="${PROJECT_ID}" --data-file=-
  log "Added new version to ${name}"
}

for entry in "${SECRETS[@]}"; do
  name="${entry%%:*}"
  var="${entry#*:}"
  value="${!var:-}"
  if [ -z "${value}" ] && [ -t 0 ]; then
    read -r -s -p "Value for ${name} (${var}) — empty to skip: " value
    echo
  fi
  if [ -z "${value}" ]; then
    log "Skipping ${name} (no value provided)"
    continue
  fi
  upsert_secret "${name}" "${value}"
done

echo
log "Rotation: re-run this script with the new value — Cloud Run picks up"
log ":latest on the NEXT deploy/revision, so redeploy api+worker afterwards"
log "(see docs/deploy-gcp.md § Rotating secrets)."
