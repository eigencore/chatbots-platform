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

## Contract-blocked

- Workspace switcher: organizations/workspaces management is not documented; use a single env-driven workspace ID for now.
- Skills: endpoints are not documented; keep existing mock behavior.
- Channels: endpoints are not documented; keep existing mock behavior.
- MCP servers: endpoints are not documented; keep existing mock behavior.
- Knowledge bases: endpoints are not documented; keep existing mock behavior.
- Contacts: endpoints are not documented; keep existing mock behavior.
- Audit logs: global audit-log endpoints are not documented; keep existing mock behavior.
- Dashboard stats: dashboard/stat endpoints are not documented; keep existing mock behavior.
- AI chat: endpoints are not documented; keep existing mock behavior.
