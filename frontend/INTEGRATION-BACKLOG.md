# Frontend Integration Backlog

Source of truth: `docs/api-contracts.md`. Do not consume endpoints until documented there.

## Phase 1

- Agents: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Tools: list/create/get integrated. PATCH/DELETE remain disabled until documented.
- Prompts: full documented CRUD, versions, and audit use the shared API client.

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
