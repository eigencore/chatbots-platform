#!/usr/bin/env bash
# ⚠ PAUSED: task kind names below are from the deleted Go backend. Update
# queue names to match the new backend's task kinds when it ships.
#
# 05 — Cloud Tasks queues: one queue per task kind so each workload gets its
# own rate limit and concurrency cap. These caps ARE the backpressure v1
# never had (architecture.md §5: Pub/Sub push with no concurrency limit
# caused self-amplifying retry storms) — keep them conservative and raise
# them deliberately, with data.
#
# Queue names must match queue.QueueID in the backend:
#   <QUEUE_PREFIX>-<kind with "." and "_" mapped to "-">
# and MAX_ATTEMPTS must match CLOUD_TASKS_MAX_ATTEMPTS on the worker (it
# dead-letters the queue_tasks row on the delivery it knows to be the last).
#
# Usage: PROJECT_ID=my-project ./05-queues.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

# Total attempts per task (first + retries). Mirrors the postgres driver's
# default max_attempts=5 and CLOUD_TASKS_MAX_ATTEMPTS in 06-deploy.sh.
MAX_ATTEMPTS=5

# Backoff mirrors queue.Backoff: 30s doubling, capped at 10m.
MIN_BACKOFF="30s"
MAX_BACKOFF="600s"
MAX_DOUBLINGS=5

# Per-kind concurrency caps (max concurrent pushes to the worker):
#   ocr.run            — every task is 1-3 vision LLM calls: cap low; provider
#                        rate limits are the real constraint.
#   kb.ingest_document — embedding batches; moderate.
#   kb.reembed         — full-KB sweeps, the heaviest and least urgent: cap
#                        lowest so a re-embed never starves interactive work.
concurrency_for() { # concurrency_for <kind>
  case "$1" in
    ocr.run)            echo 4 ;;
    kb.ingest_document) echo 4 ;;
    kb.reembed)         echo 2 ;;
    *)                  echo 2 ;;
  esac
}

# Dispatch rate cap (tasks/second). Generous relative to the concurrency
# caps — concurrency is the binding limit; the rate cap is a second seatbelt
# against enqueue storms.
MAX_DISPATCHES_PER_SECOND=10

for kind in "${TASK_KINDS[@]}"; do
  queue="$(queue_id "${kind}")"
  concurrency="$(concurrency_for "${kind}")"
  common_flags=(
    --project="${PROJECT_ID}"
    --location="${REGION}"
    --max-concurrent-dispatches="${concurrency}"
    --max-dispatches-per-second="${MAX_DISPATCHES_PER_SECOND}"
    --max-attempts="${MAX_ATTEMPTS}"
    --min-backoff="${MIN_BACKOFF}"
    --max-backoff="${MAX_BACKOFF}"
    --max-doublings="${MAX_DOUBLINGS}"
  )
  if gcloud tasks queues describe "${queue}" \
    --project="${PROJECT_ID}" --location="${REGION}" >/dev/null 2>&1; then
    log "Updating queue ${queue} (kind ${kind}, concurrency ${concurrency})"
    gcloud tasks queues update "${queue}" "${common_flags[@]}"
  else
    log "Creating queue ${queue} (kind ${kind}, concurrency ${concurrency})"
    gcloud tasks queues create "${queue}" "${common_flags[@]}"
  fi
done

log "Queues ready:"
gcloud tasks queues list --project="${PROJECT_ID}" --location="${REGION}" \
  --filter="name:${QUEUE_PREFIX}-" \
  --format='table(name.basename(), rateLimits.maxConcurrentDispatches, retryConfig.maxAttempts)'
