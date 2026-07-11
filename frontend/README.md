# EigenCore Chatbots Platform

React dashboard for managing AI agents, prompts, tools, knowledge bases, channels, contacts, audit logs, workspaces and organization settings.

## Stack

- Vite + React + TypeScript
- Tailwind CSS v4
- TanStack Router
- TanStack Query
- Zod
- Oxlint

## Commands

```bash
npm install
npm run dev
npm run typecheck
npm run lint
npm run build
```

## Design Direction

- Compact dashboard UI with workspace-scoped navigation.
- Dark mode and light mode support.
- EigenCore palette: `#000000`, `#EFECE3`, `#4A70A9`, `#8FABD4`, `#34527D`.
- Geometric surfaces, restrained motion and low visual noise.
- Typed mock APIs colocated with feature modules.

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
