# Frontend Integration Backlog

Source of truth: `docs/api-contracts.md`. Do not consume endpoints until documented there.

## Phase 1

- Agents: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Tools: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Prompts: full documented CRUD, versions, and audit use the shared API client.

## Phase 2

- Workspace scoping: route `$workspaceSlug` is sent as `X-Workspace-ID`; env values provide the default route/workspace fallback.
- Workspace switcher: reduced to the current route workspace only until organizations/workspaces endpoints are documented.
- OCR: extractors, bindings, and runs use documented list endpoints. Extractor builder and taxonomy trigger classes remain local UI state because taxonomy endpoints and extractor create request shape are not documented.
- OCR runs: cost displays as pending because no usage/cost field exists on the documented `Run` contract.
- Tools: page supports declarative HTTP, JS-expression, read-only native catalog, and MCP-specific forms using documented `ToolVersion.invocationType` and `invocationConfigJson`.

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
