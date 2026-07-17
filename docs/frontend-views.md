# Frontend views

Route tree, what each view does, and env configuration. Updated 2026-07-17.

> **Note:** The Go backend has been removed. Endpoint mappings below describe the *intended* contract for the rebuild. During dev, set `VITE_AUTH_MODE=mock` to bypass auth entirely.

## Route tree

Routes are code-based (TanStack Router, `frontend/src/app/router.tsx`); pages lazy-load from `src/app/lazy-pages`. The whole panel hangs off `/dashboard/$orgSlug/$workspaceSlug`.

```
/                                    → redirect to the default org/workspace dashboard
/login, /register                    → auth pages (bypassed when VITE_AUTH_MODE=mock)
/dashboard/$orgSlug/$workspaceSlug   → AppShell layout
    /                    dashboard
    /agents              agents CRUD
    /prompts             prompts CRUD + versions + audit
    /tools               tools CRUD (http | expression | internal | mcp)
    /skills              skills CRUD
    /knowledge-bases     KBs + documents + hybrid search
    /ocr                 OCR extractors/bindings/runs/taxonomy
    /mcp-servers         MCP servers CRUD + test/discover
    /channels            channels CRUD
    /ai-chat             conversations + streaming chat
    /contacts            contacts CRUD
    /audit-logs          global audit feed
    /workspace-settings  workspace settings
    /organization-settings org/members/invitations
    /mock-debug          BNPL mock server data browser (dev only)
```

## Views → endpoints

The backend is being rebuilt. The table below documents the *intended* contract. During dev, most views have local mock data or are non-functional until the new backend ships.

| View | Purpose | Endpoint contract (for rebuild) |
|---|---|---|
| dashboard | Command-center metrics | Stats endpoints (not yet designed) |
| agents | CRUD of AI agents; provider/model pickers | `GET/POST /agents`, `GET/PATCH/DELETE /agents/{id}`, `GET /llm/providers` |
| prompts | Prompt CRUD, version history, per-prompt audit | `GET/POST /prompts`, `PATCH/DELETE /prompts/{id}`, `GET /prompts/{id}/versions`, `GET /prompts/{id}/audit` |
| tools | Tool CRUD with per-invocation-type forms | `GET/POST /tools`, `GET/PATCH/DELETE /tools/{id}` |
| skills | Skill CRUD | `GET/POST /skills`, `PATCH/DELETE /skills/{id}` |
| knowledge-bases | KB CRUD, document upload, hybrid/semantic/keyword search | `GET/POST /knowledge-bases`, `PATCH/DELETE /knowledge-bases/{id}`, `GET/POST /knowledge-bases/{id}/documents`, `POST /knowledge-bases/{id}/search` |
| ocr | OCR operations view | `GET /ocr/extractors`, `GET /ocr/bindings`, `GET /ocr/runs`, `GET /ocr/taxonomy-classes` |
| mcp-servers | MCP server CRUD, connectivity test, tool discovery | `GET/POST /mcp-servers`, `PATCH/DELETE /mcp-servers/{id}`, `POST .../test`, `POST .../discover` |
| channels | Channel CRUD | `GET/POST /channels`, `PATCH/DELETE /channels/{id}` |
| ai-chat | Conversation list/create/rename/archive/delete; streaming turns with tool-use | `GET/POST /conversations`, `PATCH/DELETE /conversations/{id}`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages` (SSE) |
| contacts | Contact CRUD with consent mapping | `GET/POST /contacts`, `PATCH/DELETE /contacts/{id}` |
| audit-logs | Global audit feed | `GET /audit-events` |
| auth (login/register) | Session login, bootstrap register | `GET /auth/me`, `POST /auth/login`, `POST /auth/register`, `POST /auth/logout` |
| workspace-settings | Workspace settings | `PATCH /workspaces/{id}` |
| organization-settings | Org profile, members/roles, invitations, secrets | `GET /organizations/{orgId}/members`, invitations, secrets |
| **mock-debug** | **Dev-only browser for the BNPL mock server data** — users, orders, payments, shipments, scenario tags | **Calls mock server directly** (`http://localhost:3001/api/v1/*`) — no platform backend involved |

## Mock debug view

The `mock-debug` route is a temporary development tool. It calls the [BNPL mock server](../mock-server/API.md) directly (not the platform backend) to browse the 50 synthetic users, their orders/payments/shipments, and the anomaly scenario tags assigned to each. This view will be removed once the AI agent tools are built and tested.

## Dev commands & env

Scripts (`frontend/package.json`, run with `bun run <script>`): `dev`, `build`, `preview`, `typecheck` (tsc -b), `lint` (oxlint), `test` / `test:watch` (vitest).

Env vars (in `frontend/.env`):

| Var | Default | Used for |
|---|---|---|
| `VITE_AUTH_MODE` | _(unset = real auth)_ | Set to `mock` to bypass auth with a fixed dev identity — no backend needed |
| `VITE_API_BASE_URL` | `http://localhost:18080` | Platform API base (when backend exists) |
| `VITE_MOCK_SERVER_URL` | `http://localhost:3001` | BNPL mock server base (used by mock-debug view) |
| `VITE_ORG_SLUG` | `eigencore` | Default route org slug |
| `VITE_WORKSPACE_SLUG` | `default` | Default route workspace slug |
