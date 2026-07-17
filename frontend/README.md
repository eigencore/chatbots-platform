# EigenCore Chatbots Platform

React dashboard for managing AI agents, prompts, tools, knowledge bases, channels, contacts, audit logs, workspaces and organization settings.

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS v4
- TanStack Router + TanStack Query
- Zod
- Oxlint
- Bun (package manager + runner)

## Commands

```bash
bun install
bun run dev          # → http://localhost:5173
bun run typecheck
bun run lint
bun run build
bun run test
```

## Dev environment

Set `VITE_AUTH_MODE=mock` in `.env` to bypass the backend login with a fixed dev identity. Without this, the frontend tries to reach the (currently non-existent) platform backend.

The BNPL mock server (`../mock-server/`) must be running on port 3001 for the mock-debug view to work.

```bash
# frontend/.env
VITE_AUTH_MODE=mock
```

## Design Direction

- Compact dashboard UI with workspace-scoped navigation.
- Dark mode and light mode support.
- EigenCore palette: `#000000`, `#EFECE3`, `#4A70A9`, `#8FABD4`, `#34527D`.
- Geometric surfaces, restrained motion and low visual noise.

## Current Modules

- Dashboard shell with organization/workspace routing.
- Agents with provider/model catalog selection.
- Skills, prompts and tools.
- Knowledge bases with connectors and RAG test workflow.
- OCR workflows.
- MCP servers.
- Channels, AI chat and contacts.
- Audit logs.
- Workspace settings.
- Organization settings with members, invitations and secrets.
- **Mock debug** — dev-only BNPL mock server data browser (`/mock-debug`).
- **Auth bypass** — `VITE_AUTH_MODE=mock` skips backend login for dev.
