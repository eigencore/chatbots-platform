#!/usr/bin/env bash
# 07 — Map api.<DOMAIN> to the api Cloud Run service and print the DNS
# records to create. Idempotent.
#
# Prerequisite: the domain must be verified in Google Search Console for the
# account running gcloud (`gcloud domains list-user-verified` to check).
#
# Usage: PROJECT_ID=my-project DOMAIN=example.com ./07-domain.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

: "${DOMAIN:?export DOMAIN=<apex domain, e.g. example.com> first}"
API_HOST="api.${DOMAIN}"

if gcloud beta run domain-mappings describe --domain="${API_HOST}" \
  --project="${PROJECT_ID}" --region="${REGION}" >/dev/null 2>&1; then
  log "Domain mapping ${API_HOST} already exists"
else
  log "Mapping ${API_HOST} → ${SERVICE_API}"
  gcloud beta run domain-mappings create \
    --project="${PROJECT_ID}" --region="${REGION}" \
    --service="${SERVICE_API}" --domain="${API_HOST}"
fi

echo
log "DNS records to create at your DNS provider (TLS provisions automatically"
log "once they resolve; can take up to an hour):"
gcloud beta run domain-mappings describe --domain="${API_HOST}" \
  --project="${PROJECT_ID}" --region="${REGION}" \
  --format='table(status.resourceRecords[].name, status.resourceRecords[].type, status.resourceRecords[].rrdata)'

cat <<EOF

Frontend DNS (app.${DOMAIN} → Firebase Hosting, see 08-frontend.sh):
  Firebase prints its own A records when you add the custom domain in the
  Hosting console (Hosting → Add custom domain → app.${DOMAIN}). Do that
  after the first 08-frontend.sh deploy.

Same-site layout (why app.* + api.* matters):
  app.${DOMAIN} and api.${DOMAIN} share the registrable domain, so the
  api's SameSite=Lax session cookie is sent on XHR/fetch from the app with
  credentials. CORS_ALLOWED_ORIGINS=https://app.${DOMAIN} (06-deploy.sh)
  completes the pairing.
EOF
