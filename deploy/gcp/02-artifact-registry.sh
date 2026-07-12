#!/usr/bin/env bash
# 02 — Create the docker repository in Artifact Registry and configure the
# local docker client to push to it. Idempotent.
#
# Usage: PROJECT_ID=my-project ./02-artifact-registry.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

if gcloud artifacts repositories describe "${AR_REPO}" \
  --project="${PROJECT_ID}" --location="${REGION}" >/dev/null 2>&1; then
  log "Repository ${AR_REPO} already exists in ${REGION}"
else
  log "Creating docker repository ${AR_REPO} in ${REGION}"
  gcloud artifacts repositories create "${AR_REPO}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --repository-format=docker \
    --description="chatbots-platform images (backend + migrate)"
fi

log "Configuring docker auth for ${AR_HOST}"
gcloud auth configure-docker "${AR_HOST}" --quiet

log "Images will live at:"
echo "  ${IMAGE_BACKEND}:<tag>"
echo "  ${IMAGE_MIGRATE}:<tag>"
