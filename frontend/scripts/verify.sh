#!/usr/bin/env bash
# Single-entry quality gate for frontend.
# Same bar as CI — run this before pushing.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ bun install (frozen lockfile)"
bun install --frozen-lockfile

echo "→ oxlint"
bunx oxlint

echo "→ tsc --noEmit"
bunx tsc --noEmit

echo "→ vitest + coverage (≥80%)"
bun run test

echo "→ vite build"
bunx vite build

echo "✅ All checks passed"
