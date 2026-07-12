# Frontend views

Route tree, what each view does, and which backend endpoints it consumes. Companion to [api-contracts.md](./api-contracts.md) (the endpoint reference) and [../frontend/INTEGRATION-BACKLOG.md](../frontend/INTEGRATION-BACKLOG.md) (integration status). Updated 2026-07-11.

## Route tree

Routes are code-based (TanStack Router, `frontend/src/app/router.tsx`); pages lazy-load from `src/app/lazy-pages`. The whole panel hangs off `/dashboard/$orgSlug/$workspaceSlug` — the slugs live only in the URL; API calls carry the workspace via the `X-Workspace-ID` header instead (set by `src/lib/api-client.ts`).

```
/                                    → redirect to the default org/workspace dashboard
/login, /register                    → auth pages (session cookie cp_session)
/dashboard/$orgSlug/$workspaceSlug   → AppShell layout
    /                    dashboard        (metrics — still mocked)
    /agents              agents CRUD
    /prompts             prompts CRUD + versions + audit
    /tools               tools CRUD (http | expression | internal | mcp)
    /skills              skills CRUD
    /knowledge-bases     KBs + documents + hybrid search
    /ocr                 OCR extractors/bindings/runs/taxonomy (read-only)
    /mcp-servers         MCP servers CRUD + test/discover
    /channels            channels CRUD
    /ai-chat             conversations + SSE streaming chat
    /contacts            contacts CRUD
    /audit-logs          global audit feed with filters
    /workspace-settings  workspace settings        (mocked)
    /organization-settings org/members/invitations (mocked)
```

## Views → endpoints

All endpoints below are under `/api/v1` (see api-contracts.md for shapes).

| View | Purpose | Endpoints consumed |
|---|---|---|
| dashboard | Command-center metrics | **None — hardcoded metrics** (contract-blocked: no stats endpoints yet) |
| agents | CRUD of AI agents; provider/model pickers | `GET/POST /agents`, `GET/PATCH/DELETE /agents/{id}`, `GET /llm/providers` |
| prompts | Prompt CRUD, version history, per-prompt audit | `GET/POST /prompts`, `PATCH/DELETE /prompts/{id}`, `GET /prompts/{id}/versions`, `GET /prompts/{id}/audit` |
| tools | Tool CRUD with per-invocation-type forms | `GET/POST /tools`, `GET/PATCH/DELETE /tools/{id}` |
| skills | Skill CRUD (catalog metadata; no runtime effect yet) | `GET/POST /skills`, `PATCH/DELETE /skills/{id}` |
| knowledge-bases | KB CRUD, document upload with processing-state polling, hybrid/semantic/keyword search | `GET/POST /knowledge-bases`, `PATCH/DELETE /knowledge-bases/{id}`, `GET/POST /knowledge-bases/{id}/documents`, `DELETE .../documents/{docId}`, `POST /knowledge-bases/{id}/search` |
| ocr | Read-only OCR operations view | `GET /ocr/extractors`, `GET /ocr/bindings`, `GET /ocr/runs`, `GET /ocr/taxonomy-classes` |
| mcp-servers | MCP server CRUD, connectivity test, tool discovery | `GET/POST /mcp-servers`, `PATCH/DELETE /mcp-servers/{id}`, `POST .../test`, `POST .../discover` |
| channels | Channel CRUD (webhook ingestion not implemented backend-side) | `GET/POST /channels`, `PATCH/DELETE /channels/{id}` |
| ai-chat | Conversation list/create/rename/archive/delete; streaming turns with tool-use/result blocks, abort, usage | `GET/POST /conversations`, `PATCH/DELETE /conversations/{id}`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages` (SSE via fetch/ReadableStream) |
| contacts | Contact CRUD with consent mapping | `GET/POST /contacts`, `PATCH/DELETE /contacts/{id}` |
| audit-logs | Global audit feed | `GET /audit-events?resource_type&action&limit` |
| auth (login/register) | Session login, bootstrap register, account menu | `GET /auth/me`, `POST /auth/login`, `POST /auth/register`, `POST /auth/logout` |
| workspace-settings | Workspace settings | **Mock in-memory** (`workspace-settings.api.ts`) — no workspace PATCH endpoint exists yet |
| organization-settings | Org profile, members/roles, invitations, secrets | **Mock in-memory** (`organization-settings.api.ts`) — members/invitations endpoints exist and are documented; wiring is pending. Secrets have no backend (secrets resolver pending) |

## Mocked / pending

- **dashboard** — static numbers; blocked on stats endpoints (not documented/built).
- **organization-settings** — fully mocked despite real, documented endpoints for members (`GET /organizations/{orgId}/members`, `PATCH/DELETE .../members/{userId}`) and invitations (`GET/POST .../invitations`, `POST /auth/invitations/accept`). The secrets tab has no backend at all.
- **workspace-settings** — fully mocked; only `POST /organizations/{orgId}/workspaces` (create) exists.
- **agent capabilities UI** — endpoints exist (`GET/PUT /agents/{id}/versions/{version}/capabilities`); editor UI pending (see INTEGRATION-BACKLOG).

## Dev commands & env

Scripts (`frontend/package.json`, run with `bun run <script>`): `dev`, `build`, `preview`, `typecheck` (tsc -b), `lint` (oxlint), `test` / `test:watch` (vitest).

Env vars read by `src/lib/api-client.ts` (all have working local defaults; no `.env` needed for local dev):

| Var | Default | Used for |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:18080` | API base |
| `VITE_ORG_SLUG` | `eigencore` | default route org |
| `VITE_WORKSPACE_ID` / `VITE_WORKSPACE_SLUG` | `default` | workspace fallback when unauthenticated |
| `VITE_ACTOR_ID` / `VITE_ACTOR_EMAIL` | `local-dev` / `local-dev@chatbots-platform.local` | `X-Actor-*` headers while `AUTH_MODE=disabled` |
