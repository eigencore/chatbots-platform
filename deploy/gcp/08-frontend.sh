#!/usr/bin/env bash
# 08 — Build the frontend and deploy it to Firebase Hosting.
#
# Why Firebase Hosting and not a public GCS bucket: Hosting gives HTTPS +
# HTTP/2 + CDN + SPA rewrites (deep links like /agents/123 must serve
# index.html) + custom domain with managed certs out of the box. A public
# bucket needs a load balancer + certificate + URL map to reach parity, which
# costs more and is more moving parts for a static SPA.
#
# Prerequisites:
#   - bun (the frontend uses bun.lock) and firebase-tools installed
#   - `firebase login` done once, and Firebase enabled on the GCP project
#     (console.firebase.google.com → Add project → pick ${PROJECT_ID})
#
# Usage: PROJECT_ID=my-project DOMAIN=example.com ./08-frontend.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

: "${DOMAIN:?export DOMAIN=<apex domain, e.g. example.com> first}"

# The api must be reachable at api.<DOMAIN> (07-domain.sh) so the session
# cookie is same-site with app.<DOMAIN>.
VITE_API_BASE_URL="https://api.${DOMAIN}"
export VITE_API_BASE_URL

log "Building frontend with VITE_API_BASE_URL=${VITE_API_BASE_URL}"
(cd "${REPO_ROOT}/frontend" && bun install --frozen-lockfile && bun run build)

log "Deploying to Firebase Hosting (project ${PROJECT_ID})"
firebase deploy \
  --only hosting \
  --project "${PROJECT_ID}" \
  --config "${SCRIPT_DIR}/firebase.json"

cat <<EOF

Done. First-time custom domain setup (one time, in the console):
  Firebase console → Hosting → Add custom domain → app.${DOMAIN}
  and create the A records it prints at your DNS provider.
EOF
