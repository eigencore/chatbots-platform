#!/usr/bin/env bash
# 03 — Cloud SQL: Postgres 17 instance + database + app user, and the
# pgvector (>= 0.8) verification that rag-design.md requires. Idempotent:
# safe to re-run; existing resources are left alone.
#
# Usage:
#   PROJECT_ID=my-project ./03-cloud-sql.sh
#
# The generated DB password is printed ONCE at the end — feed it to
# 04-secrets.sh immediately; it is not stored anywhere else.
#
# Requires: psql on PATH (used via `gcloud sql connect` for the pgvector
# check).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

# Instance size. db-g1-small (shared vCPU, 1.7 GB) is enough to start and
# cheap (~USD 35/mo in us-central1); bump to db-custom-2-7680 (2 vCPU, 7.5 GB)
# when real load arrives. Change here or override via env.
TIER="${TIER:-db-g1-small}"

# Availability: ZONAL to start (architecture.md §4 wants REGIONAL/HA in prod
# from day one, but HA doubles the instance cost — flip AVAILABILITY=REGIONAL
# before real tenants land on this).
AVAILABILITY="${AVAILABILITY:-zonal}"

if gcloud sql instances describe "${SQL_INSTANCE}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  log "Instance ${SQL_INSTANCE} already exists"
else
  log "Creating Cloud SQL instance ${SQL_INSTANCE} (POSTGRES_17, ${TIER}, ${AVAILABILITY})"
  gcloud sql instances create "${SQL_INSTANCE}" \
    --project="${PROJECT_ID}" \
    --region="${REGION}" \
    --database-version=POSTGRES_17 \
    --tier="${TIER}" \
    --availability-type="${AVAILABILITY}" \
    --storage-type=SSD \
    --storage-size=10GB \
    --storage-auto-increase \
    --backup-start-time=06:00 \
    --retained-backups-count=7 \
    --maintenance-window-day=SUN \
    --maintenance-window-hour=8
fi

if gcloud sql databases describe "${DB_NAME}" \
  --instance="${SQL_INSTANCE}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  log "Database ${DB_NAME} already exists"
else
  log "Creating database ${DB_NAME}"
  gcloud sql databases create "${DB_NAME}" \
    --instance="${SQL_INSTANCE}" --project="${PROJECT_ID}"
fi

DB_PASSWORD=""
if gcloud sql users list --instance="${SQL_INSTANCE}" --project="${PROJECT_ID}" \
  --format='value(name)' | grep -qx "${DB_USER}"; then
  log "User ${DB_USER} already exists (password unchanged)"
else
  log "Creating user ${DB_USER} with a generated password"
  DB_PASSWORD="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32)"
  gcloud sql users create "${DB_USER}" \
    --instance="${SQL_INSTANCE}" --project="${PROJECT_ID}" \
    --password="${DB_PASSWORD}"
fi

# ── pgvector >= 0.8 (hard requirement) ───────────────────────────────────────
# rag-design.md requires pgvector >= 0.8 (halfvec + iterative index scans).
# Cloud SQL bundles a specific pgvector version per Postgres release; if this
# region/version combination ships an older one, STOP — do not deploy the
# backend against it. `gcloud sql connect` whitelists this machine's IP for
# 5 minutes and opens psql; the CREATE EXTENSION below is idempotent.
log "Verifying pgvector >= 0.8 on the instance (opens a psql session)"
VECTOR_VERSION="$(gcloud sql connect "${SQL_INSTANCE}" \
  --project="${PROJECT_ID}" --user=postgres --database="${DB_NAME}" --quiet <<'SQL' | grep -Eo '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -n1
CREATE EXTENSION IF NOT EXISTS vector;
SELECT 'pgvector-version: ' || extversion FROM pg_extension WHERE extname = 'vector';
SQL
)"

if [ -z "${VECTOR_VERSION}" ]; then
  echo "ERROR: could not determine the pgvector version (is psql installed?)." >&2
  echo "Run manually: CREATE EXTENSION IF NOT EXISTS vector; SELECT extversion FROM pg_extension WHERE extname='vector';" >&2
  exit 1
fi

MAJOR="${VECTOR_VERSION%%.*}"
MINOR_REST="${VECTOR_VERSION#*.}"
MINOR="${MINOR_REST%%.*}"
if [ "${MAJOR}" -lt 1 ] && [ "${MINOR}" -lt 8 ]; then
  echo "ERROR: pgvector ${VECTOR_VERSION} < 0.8 — rag-design.md requires >= 0.8" >&2
  echo "(halfvec + iterative index scans). Pick a region/DB version where Cloud" >&2
  echo "SQL ships pgvector >= 0.8, or wait for the maintenance rollout. Do NOT" >&2
  echo "deploy the backend against this instance." >&2
  exit 1
fi
log "pgvector ${VECTOR_VERSION} OK"

echo
log "Connection name: ${SQL_CONNECTION_NAME}"
log "DATABASE_URL for Secret Manager (unix socket via the Cloud SQL connector):"
echo "  postgres://${DB_USER}:<PASSWORD>@/${DB_NAME}?host=/cloudsql/${SQL_CONNECTION_NAME}&sslmode=disable"
if [ -n "${DB_PASSWORD}" ]; then
  echo
  echo "Generated password for ${DB_USER} (shown once, store it in 04-secrets.sh NOW):"
  echo "  ${DB_PASSWORD}"
fi
