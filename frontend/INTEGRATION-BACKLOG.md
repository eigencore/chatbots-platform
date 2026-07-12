# Frontend Integration Backlog

Source of truth: `docs/api-contracts.md`. Do not consume endpoints until documented there.

## Phase 1

- Agents: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Tools: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Prompts: full documented CRUD, versions, and audit use the shared API client.

## Phase 2

- Workspace scoping: route `$workspaceSlug` is sent as `X-Workspace-ID`; env values provide the default route/workspace fallback.
- Workspace switcher: reduced to the current route workspace only until organizations/workspaces endpoints are documented.
- OCR: extractors, bindings, runs, and taxonomy classes use documented list endpoints. Extractor builder publish remains disabled until the create request body is fully shaped in the contract.
- OCR runs: cost, tokens, model ID, attempts, and review status use the documented `Run` contract.
- Tools: page supports declarative HTTP, JS-expression, read-only native catalog, and MCP-specific forms using documented `ToolVersion.invocationType` and `invocationConfigJson`.

## Contract updates integrated

- Agents: PATCH and DELETE are integrated; DELETE archives agents.
- Tools: PATCH and DELETE are integrated; DELETE archives tools.
- Tools: `invocationConfigJson` writes the documented `http` and `expression` shapes exactly.
- OCR: taxonomy classes now use `GET /api/v1/ocr/taxonomy-classes`.
- OCR: runs now display documented `needs_review`, `dead_lettered`, `modelId`, token/cost fields, and attempts-compatible schemas.
- Skills: documented CRUD endpoints are integrated; responses are Zod-parsed and transformed into the existing UI shape.
- Channels: documented CRUD endpoints are integrated; nullable event timestamps are normalized for the existing UI.
- MCP servers: documented CRUD endpoints are integrated; nullable heartbeat timestamps are normalized for the existing UI.
- Knowledge bases: documented CRUD, per-KB RAG config, document list/create/delete with processing-state polling, and hybrid/semantic/keyword search are integrated.
- Contacts: documented CRUD endpoints are integrated, including `phone` and backend `consent` mapped to the existing UI consent field.
- Audit logs: global `GET /api/v1/audit-events` feed is integrated with documented filters for `resource_type`, `action`, and `limit`.
- Auth: login, bootstrap register, logout, `/auth/me`, route guarding, real account menu, role-aware channel/settings UI, and real workspace selection from org memberships are integrated.
- AI chat: conversations list/create/rename/archive/delete, persisted messages, SSE streaming turns, tool-use/result blocks, abort/Stop, and usage display are integrated.

## Contract-blocked

- Dashboard stats: dashboard/stat endpoints are not documented; keep existing mock behavior.
- Channel webhook ingestion endpoints are not documented; do not consume channel events beyond the documented channel metadata fields.
- Workspace settings: only workspace create (`POST /organizations/{orgId}/workspaces`) exists; the settings view stays mocked until update endpoints are documented.
- Organization secrets tab: no backend (secrets resolver pending in DECISIONS-PENDING); keep mocked.

## Pending integration

- Organization settings: members (`GET /organizations/{orgId}/members`, `PATCH/DELETE .../members/{userId}`) and invitations (`GET/POST .../invitations`, `POST /auth/invitations/accept`) are documented and live — replace the in-memory mock in `organization-settings.api.ts` for those tabs.
- Agent capabilities UI: the agent editor should let users attach tools, knowledge bases, and MCP servers to an agent version using the new endpoints `GET/PUT /api/v1/agents/{id}/versions/{version}/capabilities` (see api-contracts.md § Agent version capabilities). PUT is a full replacement (send the complete desired list); `skill`/`subagent`/`ocr_extractor` return 422 ("not executable yet") and should not be offered. Attaching a knowledge base implicitly gives the agent the native `kb_search` tool restricted to the attached KBs — worth surfacing in the UI copy.
