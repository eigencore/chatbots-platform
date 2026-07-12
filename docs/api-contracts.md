# API Contracts

Status: **living document** — seeded 2026-07-10 from the implemented backend code.
Owner: **backend agent**. Every new or changed endpoint is documented here BEFORE implementation. The frontend consumes ONLY what is documented here — if an endpoint is not in this file, it does not exist.

Verified against: `backend/internal/httpapi/server.go` (routes), `internal/*/model.go` (shapes), `internal/apijson/respond.go` (errors).

---

## Conventions

- **Base URL:** `http://localhost:18080` in local dev (frontend: `VITE_API_BASE_URL`). All domain routes are under `/api/v1`.
- **Workspace scoping:** header `X-Workspace-ID: <id>` (fallback: query `workspace_id`; default `"default"`). Send it on every domain request. When `AUTH_MODE=required` the workspace must belong to an organization the authenticated user is a member of (`403` otherwise).
- **Actor:** with `AUTH_MODE=disabled` (current default), headers `X-Actor-ID` / `X-Actor-Email` (defaults `local-dev` / `local-dev@chatbots-platform.local`). With `AUTH_MODE=required` the actor always comes from the session; the headers are ignored.
- **Auth (when `AUTH_MODE=required`):** session cookie `cp_session` (HTTP-only, `SameSite=Lax`, `Secure` outside development) set by login/register, or `Authorization: Bearer <token>` for API clients. Unauthenticated requests to protected routes → `401`; insufficient role → `403`. See the Auth section for roles.
- **Content type:** `application/json`. Request bodies are decoded with `DisallowUnknownFields` — **unknown fields cause a 400.** Do not send extra keys.
- **Errors:** all non-2xx responses have the shape `{"error": "<message>"}`.
  - `400` — invalid JSON body / missing required field / unknown field.
  - `404` — resource not found in this workspace.
  - `500` — internal error (generic message; details go to server logs).
  - `503` — `{"error": "DATABASE_URL is not configured"}` — the DB is unavailable. Every domain endpoint can return this; the frontend must handle it as a distinct "backend up, storage down" state.
- **Timestamps:** RFC 3339 strings (Go `time.Time` JSON encoding). Nullable fields are `null`, not omitted.
- **`*Json` fields** (`configJson`, `inputSchemaJson`, …) are raw JSON values (object/array), not strings.
- List endpoints return **bare JSON arrays** (no envelope, no pagination yet).

---

## Auth & organizations

> Server-side sessions with opaque 256-bit tokens (only the SHA-256 is stored). Delivery: HTTP-only cookie `cp_session` **and** the raw token in the login/register response for `Authorization: Bearer` API clients. Sessions last 30 days; `lastSeenAt` refreshes at most once per minute. Passwords are hashed with argon2id. The identity layer is pluggable (`IdentityProvider`); only the local email+password provider exists today — external IdPs (OAuth/OIDC, Firebase, JumpCloud) will map their claims onto the same `auth_identities` rows without contract changes.
>
> `AUTH_MODE=disabled` (default until the frontend integrates): every route behaves as before (actor headers). The auth endpoints below still work, so the frontend can build against them before the flip. `AUTH_MODE=required`: every `/api/v1` route except `POST /auth/register`, `POST /auth/login` and `POST /auth/invitations/accept` requires a session.

**Roles** (per organization): `viewer` (read-only) < `member` (CRUD on domain resources) < `admin` (settings, secrets, members, invitations, channels) < `owner` (org lifecycle, owner-role changes). Role checks apply to the org that owns the request's workspace.

| Method & path | Request | Response |
|---|---|---|
| `POST /api/v1/auth/register` | `RegisterRequest` | `201` → `SessionResponse` \| `403` when signup is closed |
| `POST /api/v1/auth/login` | `{email, password}` | `200` → `SessionResponse` \| `401` bad credentials \| `429` too many attempts (per email+IP backoff) |
| `POST /api/v1/auth/logout` | — (session) | `200` → `{"status":"logged_out"}` (cookie cleared, session revoked) |
| `GET /api/v1/auth/me` | — (session) | `200` → `Me` \| `401` |
| `POST /api/v1/auth/invitations/accept` | `AcceptInvitationRequest` | `200` → `SessionResponse` \| `400` invalid/expired token |
| `GET /api/v1/organizations` | — (session) | `200` → `Organization[]` (orgs the user belongs to) |
| `POST /api/v1/organizations/{orgId}/workspaces` | `{name, timezone?}` (admin+) | `201` → `Workspace` |
| `GET /api/v1/organizations/{orgId}/members` | — (member+) | `200` → `Member[]` |
| `PATCH /api/v1/organizations/{orgId}/members/{userId}` | `{role}` (admin+; granting/revoking `owner` requires owner) | `200` → `Member` \| `404` |
| `DELETE /api/v1/organizations/{orgId}/members/{userId}` | — (admin+; removing an owner requires owner; the last owner cannot be removed) | `200` → `{"status":"removed"}` \| `404` |
| `GET /api/v1/organizations/{orgId}/invitations` | — (admin+) | `200` → `Invitation[]` (pending only; tokens are never returned here) |
| `POST /api/v1/organizations/{orgId}/invitations` | `{email, role}` (admin+) | `201` → `Invitation` — **includes the raw `token` exactly once** |

- **Register semantics:** the very first user bootstraps the platform — user + organization are created and the user becomes `owner`. After that, register returns `403` unless `AUTH_ALLOW_OPEN_SIGNUP=true`; invitations are the normal path.
- Emails are case-insensitive (normalized to lower case). Passwords: minimum 10 characters.
- Invitations expire after 7 days; accepting one either creates the user (name+password required if new) or attaches the org membership to the existing user with that email.

```ts
RegisterRequest  = { email: string, password: string, name: string, organizationName?: string }
SessionResponse  = { token: string, expiresAt: string, user: User }   // token also set as cp_session cookie
User             = { id: string, email: string, name: string, status: string, createdAt: string }
Me               = { user: User, orgs: OrgMembership[] }
OrgMembership    = { id: string, slug: string, name: string, role: string, workspaces: Workspace[] }
Workspace        = { id: string, organizationId: string, name: string, timezone: string, createdAt: string }
Organization     = { id: string, slug: string, name: string, status: string, role: string, createdAt: string }
Member           = { userId: string, email: string, name: string, role: string, createdAt: string }
Invitation       = { id: string, organizationId: string, email: string, role: string,
                     expiresAt: string, createdAt: string, token?: string }  // token only on create
AcceptInvitationRequest = { token: string, name?: string, password?: string }
```

## Health

| Method & path | Response |
|---|---|
| `GET /healthz` | `200 {"status":"ok"}` |
| `GET /readyz` | `200` when DB pingable, `503` otherwise |

## LLM catalog (static, no DB)

| Method & path | Response |
|---|---|
| `GET /api/v1/llm/providers` | `200` → `Provider[]` |
| `GET /api/v1/llm/models` | `200` → `Model[]` (flattened across providers) |

```ts
Provider = { id: string, label: string, models: Model[], status: "available" | "requires_secret" }
Model    = { contextWindow: number, id: string, label: string, recommendedFor: string[] }
```

## Agents

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/agents` | — | `200` → `Agent[]` |
| `POST /api/v1/agents` | `CreateAgentRequest` (`name` required) | `201` → `Agent` |
| `GET /api/v1/agents/{id}` | — | `200` → `Agent` \| `404` |
| `PATCH /api/v1/agents/{id}` | `UpdateAgentRequest` (`name` required) | `200` → `Agent` \| `404` |
| `DELETE /api/v1/agents/{id}` | — | `200` → `{"status":"archived"}` \| `404` |
| `GET /api/v1/agents/{id}/versions/{version}/capabilities` | — | `200` → `AgentCapability[]` \| `404` agent/version unknown |
| `PUT /api/v1/agents/{id}/versions/{version}/capabilities` | `AgentCapabilityRequest[]` (bare array) | `200` → `AgentCapability[]` \| `400` invalid entry \| `404` \| `422` type not executable yet |

- **PATCH always creates a new version**: the `agents` row metadata is updated in place and a new `agent_versions` row (`version = latest + 1`) is inserted from `request.version`. The response's `latestVersion` reflects the new version. Omitted `version` fields fall back to the same defaults as create (they do NOT inherit the previous version's values — send the full desired version config).
- **DELETE is a soft delete**: sets `status` to `"archived"`. Archived agents disappear from `GET` list/detail. Deleting an already-archived (or unknown) id returns `404`.

```ts
Agent = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  status: string,            // "draft" | "active" | "paused" | "archived"
  icon: string, color: string, owner: string,
  latestVersion: AgentVersion, createdAt: string, updatedAt: string
}
AgentVersion = {
  id: string, version: number, modelId: string, promptRef: string,
  promptVersion: number | null, temperature: number | null, maxSteps: number,
  routingMode: string,       // "direct" | "tool_use" | "planner" | "router"
  responseMode: string,      // "text" | "json_schema" | "tool_result"
  configJson: unknown        // raw JSON object
}
CreateAgentRequest = {
  slug?: string, name: string, description?: string, status?: string,
  icon?: string, color?: string, owner?: string,
  version: {                 // same fields as AgentVersion minus id/version
    modelId?: string, promptRef?: string, promptVersion?: number | null,
    temperature?: number | null, maxSteps?: number, routingMode?: string,
    responseMode?: string, configJson?: unknown
  }
}
UpdateAgentRequest = CreateAgentRequest   // slug is ignored on update (immutable)
```

### Agent version capabilities

What an agent version can use at runtime: tools, knowledge bases, MCP servers. `{version}` is the **version number** (e.g. `1`), not the version id. **PUT is a full replacement** of the list (send the complete desired state — see DECISIONS-PENDING for PUT-vs-PATCH); it is atomic, and a validation failure leaves the previous list untouched.

- `capabilityType`: `"tool" | "knowledge_base" | "mcp_server"` are accepted. `"skill" | "subagent" | "ocr_extractor"` exist in the schema but have **no runtime yet** → `422`.
- `capabilityId` is validated against its own domain **in the request's workspace** (`tools` — workspace or platform-visibility rows, `knowledge_bases`, `mcp_servers`); unknown/cross-workspace ids → `400`.
- `capabilityVersionId` (tools only) pins a specific `tool_versions` row; `null` means "latest". Knowledge bases and MCP servers are unversioned — sending a pin for them → `400`.
- Duplicate `(capabilityType, capabilityId)` pairs in one request → `400`.
- Attaching a `knowledge_base` capability exposes the native `kb_search` tool to the agent, restricted to the attached KBs (see AI Chat).
- The platform `kb_search` catalog row **cannot be attached as a `tool` capability** → `422` (`"kb_search" is attached via knowledge_base capabilities, not as a tool`). Its access is only ever granted — with its KB scope — through `knowledge_base` capabilities.

```ts
AgentCapability = {
  id: string, agentVersionId: string,
  capabilityType: string,               // "tool" | "knowledge_base" | "mcp_server" | (modeled: "skill" | "subagent" | "ocr_extractor")
  capabilityId: string,
  capabilityVersionId: string | null,   // tools only
  enabled: boolean,
  configJson: unknown,                  // reserved per-capability config (default {})
  createdAt: string
}
AgentCapabilityRequest = {
  capabilityType: string, capabilityId: string,
  capabilityVersionId?: string | null,
  enabled?: boolean,                    // default true
  configJson?: unknown                  // default {}; must be valid JSON when present (else 400)
}
```

## Tools

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/tools` | — | `200` → `Tool[]` |
| `POST /api/v1/tools` | `CreateToolRequest` (`name` required) | `201` → `Tool` |
| `GET /api/v1/tools/{id}` | — | `200` → `Tool` \| `404` |
| `PATCH /api/v1/tools/{id}` | `UpdateToolRequest` (`name` required) | `200` → `Tool` \| `404` |
| `DELETE /api/v1/tools/{id}` | — | `200` → `{"status":"archived"}` \| `404` |

- **PATCH always creates a new version**: the `tools` row metadata is updated in place and a new `tool_versions` row (`version = latest + 1`) is inserted from `request.version`. Omitted `version` fields fall back to the same defaults as create — send the full desired version config.
- **DELETE is a soft delete**: sets `status` to `"archived"`. Archived tools disappear from `GET` list/detail. Deleting an already-archived (or unknown) id returns `404`.

```ts
Tool = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  status: string,            // "draft" | "enabled" | "disabled" | "archived"
  owner: string, tags: string[],
  latestVersion: ToolVersion, createdAt: string, updatedAt: string
}
ToolVersion = {
  id: string, version: number,
  inputSchemaJson: unknown, outputSchemaJson: unknown,
  invocationType: string,    // "http" | "expression" | "internal" | "mcp" | "cloud_task" | "pubsub" | "mock"
  invocationConfigJson: unknown,
  authMode: string,          // "none" | "api_key" | "oauth" | "service_account" | "secret_ref"
  secretRef: string | null, timeoutMs: number, retryPolicyJson: unknown
}
CreateToolRequest = {
  slug?: string, name: string, description?: string, status?: string,
  owner?: string, tags?: string[],
  version: { /* ToolVersion fields minus id/version; secretRef is string, not null */ }
}
UpdateToolRequest = CreateToolRequest   // slug is ignored on update (immutable)
```

### `invocationConfigJson` shapes (per `invocationType`)

The tool editor writes these shapes; the execution layer validates them at run time.

```ts
// invocationType: "http" — declarative HTTP call (tools-redesign.md §2).
// Every string in url/headers/query/body supports {{args.<path>}} and
// {{secrets.<NAME>}} placeholders. A string that is EXACTLY one {{args...}}
// placeholder keeps the argument's JSON type; any other shape becomes a string.
HttpInvocationConfig = {
  method?: string,           // default "GET"
  url: string,               // http(s) only; requests to private/internal IPs are blocked
  headers?: { [k: string]: string },
  query?: { [k: string]: string },
  body?: unknown,            // any JSON; sent as application/json
  transform?: string         // optional pure JS expression over `response` (and `args`)
}

// invocationType: "expression" — pure JS expression (tools-redesign.md §3).
// No I/O APIs (no fetch/fs/timers); hard time and result-size caps apply.
ExpressionInvocationConfig = {
  expression: string         // evaluated with `args` bound; result is the tool result
}

// invocationType: "internal" — native platform tool; config is {} (implementation
// lives in code; the catalog row is synced from the registry at boot and is
// read-only for tenants).
// invocationType: "mcp" — registered but not executable yet.
```

Every execution is audited in `tool_runs` (args/result scrubbed of secret values, latency, status `succeeded | failed | timed_out | rejected`, optional idempotent `operationId`). No public endpoint reads it yet; one will be documented here when added.

## Prompts (full CRUD + versions + audit)

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/prompts` | — | `200` → `Prompt[]` |
| `POST /api/v1/prompts` | `UpsertPromptRequest` (`name`, `template` required) | `201` → `Prompt` |
| `GET /api/v1/prompts/{id}` | — | `200` → `Prompt` \| `404` |
| `PATCH /api/v1/prompts/{id}` | `UpsertPromptRequest` | `200` → `Prompt` \| `404` |
| `DELETE /api/v1/prompts/{id}` | — | `200` → `{"status":"deleted"}` \| `404` (soft delete) |
| `GET /api/v1/prompts/{id}/versions` | — | `200` → `PromptVersion[]` |
| `GET /api/v1/prompts/{id}/audit` | — | `200` → `AuditEvent[]` |

```ts
Prompt = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  folder: string, agent: string,
  status: string,            // "draft" | "published" | "archived" | "deleted" (DB CHECK; an invalid value currently 500s — validation gap)
  owner: string, tags: string[],
  editorMode: string,        // "markdown" | "xml" | "plain"
  template: string, variables: string[],
  version: string,           // e.g. "v3" (string, not number)
  versionId: string, gitCommitSha: string | null,
  createdAt: string, updatedAt: string
}
PromptVersion = {
  id: string, promptId: string, version: string, editorMode: string,
  template: string, variables: string[], changeSummary: string,
  gitCommitSha: string | null, createdBy: string, createdAt: string
}
AuditEvent = {
  id: string, promptId: string | null, promptVersionId: string | null,
  actorId: string, actorEmail: string,
  action: string,            // "created" | "updated" | "deleted"
  diff: string, gitCommitSha: string | null, createdAt: string
}
UpsertPromptRequest = {
  agent?: string, changeSummary?: string, description?: string, editorMode?: string,
  folder?: string, name: string, owner?: string, status?: string, tags?: string[],
  template: string, variables?: string[]
}
```

## OCR (extractors, bindings, runs, taxonomy)

> Reshaped per [ocr-redesign.md](./ocr-redesign.md): an extractor version's `outputSchemaJson` is a JSON Schema passed to multimodal LLMs as a structured-output contract; the worker consumes runs asynchronously with a provider fallback chain and persists tokens, latency, and USD cost.

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/ocr/extractors` | — | `200` → `Extractor[]` |
| `POST /api/v1/ocr/extractors` | `CreateExtractorRequest` (`name` required) | `201` → `Extractor` |
| `GET /api/v1/ocr/extractors/{id}` | — | `200` → `Extractor` \| `404` |
| `GET /api/v1/ocr/bindings` | — | `200` → `Binding[]` |
| `POST /api/v1/ocr/bindings` | `CreateBindingRequest` | `201` → `Binding` |
| `GET /api/v1/ocr/runs` | — | `200` → `Run[]` |
| `POST /api/v1/ocr/runs` | `CreateRunRequest` | `202` → `Run` (status `"queued"`; the worker processes it asynchronously — poll `GET /api/v1/ocr/runs`) |
| `GET /api/v1/ocr/taxonomy-classes` | — | `200` → `TaxonomyClass[]` (platform defaults + workspace classes) |

- **Extractor semantics:** `latestVersion.providerConfigJson` carries `{"model": "<provider>/<model>"}` (e.g. `"anthropic/claude-sonnet-4-5"`); `latestVersion.fallbackPolicyJson` carries `{"models": ["<provider>/<model>", ...]}` tried in order after the primary. `outputSchemaJson` is the JSON Schema the model must satisfy; `promptTemplate` is the instruction preamble.
- **Run lifecycle:** `queued → running → succeeded | needs_review | failed | dead_lettered`. A retryable failure returns the run to `queued`; after the queue's max attempts it becomes `dead_lettered`. `needs_review` happens when the model self-reports `_confidence` below the binding's `minConfidence`.
- **Binding trigger classes:** `triggerClassIds` reference `TaxonomyClass.id` rows and are FK-validated — an unknown class is rejected, so trigger lists can never silently mismatch the classifier.

```ts
Extractor = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  status: string, owner: string, tags: string[], failureReason: string | null,
  latestVersion: ExtractorVersion, createdAt: string, updatedAt: string
}
ExtractorVersion = {
  id: string, version: number,
  provider: string,          // "anthropic" | "openai" | "google"
  providerConfigJson: unknown, inputTypes: string[],
  outputSchemaJson: unknown, promptTemplate: string,
  normalizationJson: unknown, confidencePolicyJson: unknown, fallbackPolicyJson: unknown
}
Binding = {
  id: string, workspaceId: string, extractorVersionId: string, name: string,
  consumerType: string,      // "agent" | "channel" | "workflow"
  consumerId: string, consumerName: string, trigger: string, enabled: boolean,
  minConfidence: number, lowConfidenceAction: string,
  triggerClassIds: string[], // TaxonomyClass ids; FK-validated on create
  createdAt: string, updatedAt: string
}
Run = {
  id: string, workspaceId: string, extractorVersionId: string, bindingId: string | null,
  sourceType: string, sourceUri: string,
  status: string,            // "queued" | "running" | "succeeded" | "needs_review" | "failed" | "dead_lettered"
  provider: string,
  modelId: string | null,    // "<provider>/<model>" that produced the output
  confidence: number | null, latencyMs: number | null,
  inputTokens: number | null, outputTokens: number | null,
  costUsd: number | null,    // null when no model_prices row exists for the model
  attempts: { modelId: string, latencyMs: number, error?: string }[],
  outputJson: unknown, errorMessage: string | null,
  createdAt: string, completedAt: string | null
}
TaxonomyClass = {
  id: string, workspaceId: string | null,
  visibility: string,        // "platform" | "workspace"
  slug: string, name: string, description: string,
  createdAt: string, updatedAt: string
}
```

---

## Skills

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/skills` | — | `200` → `Skill[]` |
| `POST /api/v1/skills` | `UpsertSkillRequest` (`name` required) | `201` → `Skill` |
| `GET /api/v1/skills/{id}` | — | `200` → `Skill` \| `404` |
| `PATCH /api/v1/skills/{id}` | `UpsertSkillRequest` (`name` required) | `200` → `Skill` \| `404` |
| `DELETE /api/v1/skills/{id}` | — | `200` → `{"status":"archived"}` \| `404` (soft delete) |

```ts
Skill = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  category: string,
  status: string,            // "draft" | "active" | "archived"
  owner: string, tags: string[],
  instructions: string, expectedContext: string, outputBehavior: string,
  promptBindings: PromptBinding[],
  relatedToolIds: string[],  // tool ids (loose references)
  agentIds: string[],        // agent ids (loose references)
  createdAt: string, updatedAt: string
}
PromptBinding = {
  promptId: string,
  promptName: string,        // resolved server-side from prompts
  promptVersion: string,     // resolved server-side, e.g. "v3"
  role: string               // "primary" | "fallback" | "eval" | "router"
}
UpsertSkillRequest = {
  slug?: string, name: string, description?: string, category?: string, status?: string,
  owner?: string, tags?: string[], instructions?: string, expectedContext?: string,
  outputBehavior?: string, relatedToolIds?: string[], agentIds?: string[],
  promptBindings?: { promptId: string, role?: string }[]   // names/versions are resolved, not sent
}
```

- PATCH replaces the whole skill (send the full desired state); `slug` is immutable.
- `promptBindings[].promptId` must reference an existing prompt in the workspace (FK-validated → `400` on unknown id).

## Channels

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/channels` | — | `200` → `Channel[]` |
| `POST /api/v1/channels` | `UpsertChannelRequest` (`name` required) | `201` → `Channel` |
| `GET /api/v1/channels/{id}` | — | `200` → `Channel` \| `404` |
| `PATCH /api/v1/channels/{id}` | `UpsertChannelRequest` (`name` required) | `200` → `Channel` \| `404` |
| `DELETE /api/v1/channels/{id}` | — | `200` → `{"status":"disabled"}` \| `404` (soft delete) |

```ts
Channel = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  provider: string,          // "intercom" | "whatsapp" | "webchat" | "slack" | "api"
  status: string,            // "draft" | "connected" | "degraded" | "disabled"
  agentId: string,           // agent id (loose reference; "" when unset)
  inbox: string, owner: string, tags: string[],
  webhookUrl: string,        // server-derived: /api/v1/channels/{id}/webhook (ingestion lands later)
  configJson: unknown, secretRef: string | null,
  eventCount24h: number,     // 0 until channel events exist
  lastEventAt: string | null,
  createdAt: string, updatedAt: string
}
UpsertChannelRequest = {
  slug?: string, name: string, description?: string, provider?: string, status?: string,
  agentId?: string, inbox?: string, owner?: string, tags?: string[],
  configJson?: unknown, secretRef?: string
}
```

## MCP servers

> Remote MCP servers via the official Go SDK. Transports: **streamable HTTP** (primary) and **SSE** (legacy). `stdio` is NOT supported — this is a multi-tenant server and spawning tenant processes is out of scope (see DECISIONS-PENDING). Auth headers are resolved from `secretRef` at call time; raw secrets are never stored.

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/mcp-servers` | — | `200` → `McpServer[]` |
| `POST /api/v1/mcp-servers` | `UpsertMcpServerRequest` (`name`, `endpoint` required) | `201` → `McpServer` \| `400` unsupported transport |
| `GET /api/v1/mcp-servers/{id}` | — | `200` → `McpServer` \| `404` |
| `PATCH /api/v1/mcp-servers/{id}` | `UpsertMcpServerRequest` (`name`, `endpoint` required) | `200` → `McpServer` \| `404` |
| `DELETE /api/v1/mcp-servers/{id}` | — | `200` → `{"status":"offline"}` \| `404` (soft delete) |
| `POST /api/v1/mcp-servers/{id}/test` | — | `200` → `McpTestResult` (also updates `status`/`lastCheckedAt`) \| `404` |
| `POST /api/v1/mcp-servers/{id}/discover` | — | `200` → `McpDiscoverResult` \| `404` \| `502` connection failed |

```ts
McpServer = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  endpoint: string,
  transport: string,         // "http" (streamable HTTP) | "sse" (legacy)
  headersJson: { [k: string]: string },  // static headers; values support {{secrets.NAME}}
  timeoutMs: number,         // per-call timeout (default 10000)
  authMode: string,          // "none" | "api_key" | "oauth" | "service_account"
  secretRef: string | null,  // Secret Manager reference; raw secrets are never stored/returned
  status: string,            // "draft" | "healthy" | "degraded" | "offline"
  owner: string, tags: string[], agentIds: string[],
  toolCount: number,         // tools discovered from this server (invocation_type "mcp")
  lastHeartbeatAt: string | null,
  lastCheckedAt: string | null,          // set by test/discover
  createdAt: string, updatedAt: string
}
UpsertMcpServerRequest = {
  slug?: string, name: string, description?: string, endpoint: string, transport?: string,
  headersJson?: { [k: string]: string }, timeoutMs?: number,
  authMode?: string, secretRef?: string, status?: string, owner?: string,
  tags?: string[], agentIds?: string[]
}
McpTestResult = {
  ok: boolean, status: string,           // "healthy" | "offline"
  latencyMs: number,
  serverInfo: { name: string, version: string } | null,
  error: string | null
}
McpDiscoverResult = {
  discovered: number,        // tools/list size
  created: number, updated: number,
  disabled: number,          // catalog tools whose remote tool disappeared
  tools: { toolId: string, slug: string, remoteToolName: string, status: string }[]
}
```

- **Discover** upserts one catalog tool per remote tool (`invocationType: "mcp"`, `invocationConfigJson: {serverId, remoteToolName}`, slug `mcp-<server-slug>-<tool>`); the remote `inputSchema` becomes `inputSchemaJson`. Re-discovering updates changed schemas (new version) and sets `status: "disabled"` on tools whose remote counterpart disappeared.
- MCP tools execute through the same `tool_runs`-audited executor as every other type, honoring the tool version's `timeoutMs`.

## Knowledge bases (RAG)

> Implements [rag-design.md](./rag-design.md): pgvector `halfvec` + HNSW, Postgres FTS, hybrid search with RRF fusion. Documents are ingested **asynchronously by the worker** (`kb.ingest_document`): parse → chunk (per-KB config) → embed in batches → atomic chunk replace. Changing a KB's `embeddingModel`/`embeddingDims` enqueues a re-embed sweep of stale chunks.

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/knowledge-bases` | — | `200` → `KnowledgeBase[]` |
| `POST /api/v1/knowledge-bases` | `UpsertKnowledgeBaseRequest` (`name` required) | `201` → `KnowledgeBase` \| `400` invalid embedding config |
| `GET /api/v1/knowledge-bases/{id}` | — | `200` → `KnowledgeBase` \| `404` |
| `PATCH /api/v1/knowledge-bases/{id}` | `UpsertKnowledgeBaseRequest` (`name` required) | `200` → `KnowledgeBase` \| `404` |
| `DELETE /api/v1/knowledge-bases/{id}` | — | `200` → `{"status":"archived"}` \| `404` (soft delete) |
| `GET /api/v1/knowledge-bases/{id}/documents` | — | `200` → `KBDocument[]` \| `404` |
| `POST /api/v1/knowledge-bases/{id}/documents` | `CreateKBDocumentRequest` (`title` required) | `202` → `KBDocument` (status `"pending"`, ingestion queued) \| `404` \| `409` duplicate content in this KB |
| `DELETE /api/v1/knowledge-bases/{id}/documents/{docId}` | — | `200` → `{"status":"deleted"}` \| `404` (hard delete, removes its chunks) |
| `POST /api/v1/knowledge-bases/{id}/search` | `SearchRequest` | `200` → `SearchResponse` \| `404` \| `400` \| `502` when embedding the query fails |

```ts
KnowledgeBase = {
  id: string, workspaceId: string, slug: string, name: string, description: string,
  source: string,            // "documents" | "website" | "database" | "manual"
  status: string,            // "draft" | "ready" | "indexing" | "failed" | "archived"
  embeddingProvider: string, // "openai" | "google" — per-KB configuration (v1 lesson #7)
  embeddingModel: string,    // e.g. "openai/text-embedding-3-small"
  embeddingDims: number,     // <= 1536 (column limit; see rag decision log)
  chunkSize: number,         // target tokens per chunk (default 500)
  chunkOverlap: number,      // overlap tokens (default 50)
  ftsLanguage: string,       // Postgres regconfig for the keyword leg (default "simple")
  vectorStore: string,       // always "pgvector"
  owner: string, tags: string[], agentIds: string[],
  documentCount: number, chunkCount: number,
  lastIndexedAt: string | null,
  createdAt: string, updatedAt: string
}
UpsertKnowledgeBaseRequest = {
  slug?: string, name: string, description?: string, source?: string, status?: string,
  embeddingProvider?: string, embeddingModel?: string, embeddingDims?: number,
  chunkSize?: number, chunkOverlap?: number, ftsLanguage?: string,
  owner?: string, tags?: string[], agentIds?: string[]
}
KBDocument = {
  id: string, knowledgeBaseId: string, title: string, sourceUri: string,
  mimeType: string, content: string,
  sourceType: string,        // "text" | "url" | "file"
  status: string,            // "pending" | "processing" | "ready" | "failed" | "dead_lettered"
  errorMessage: string | null,
  chunkCount: number,
  createdAt: string, updatedAt: string
}
CreateKBDocumentRequest = {
  title: string, sourceUri?: string, mimeType?: string, content?: string,
  sourceType?: string        // default "text"; "url" fetches sourceUri at ingestion
}
SearchRequest = {
  query: string,             // required
  topK?: number,             // default 8, max 50
  mode?: string,             // "hybrid" (default) | "semantic" | "keyword"
  efSearch?: number          // HNSW recall knob, default 40
}
SearchResponse = {
  mode: string,
  results: {
    chunkId: string, documentId: string, documentName: string,
    content: string, chunkIndex: number,
    score: number,                    // RRF-fused (k=60) or single-leg score
    semanticRank: number | null,      // per-leg ranks so the UI can show WHY it matched
    keywordRank: number | null,
    metadataJson: unknown
  }[]
}
```

- `embeddingDims` is capped at **1536** (the `halfvec(1536)` column): providers are asked for 1536-dim embeddings via their `dimensions`/MRL parameter; configs the column can't hold are rejected with `400`.
- Search legs: semantic = cosine over HNSW with `SET LOCAL hnsw.ef_search` + `iterative_scan=relaxed_order`; keyword = `websearch_to_tsquery(kb.ftsLanguage, query)` ranked by `ts_rank_cd`; hybrid fuses both with RRF (k=60) in SQL. The query embedding is requested **before** any DB connection is taken.

## Contacts

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/contacts` | — | `200` → `Contact[]` |
| `POST /api/v1/contacts` | `UpsertContactRequest` (`name` required) | `201` → `Contact` |
| `GET /api/v1/contacts/{id}` | — | `200` → `Contact` \| `404` |
| `PATCH /api/v1/contacts/{id}` | `UpsertContactRequest` (`name` required) | `200` → `Contact` \| `404` |
| `DELETE /api/v1/contacts/{id}` | — | `200` → `{"status":"archived"}` \| `404` (soft delete) |

```ts
Contact = {
  id: string, workspaceId: string, externalId: string, name: string,
  email: string, phone: string,
  primaryChannel: string,    // "intercom" | "whatsapp" | "webchat" | "slack" | "api"
  status: string,            // "active" | "blocked" | "archived"
  consent: string,           // "granted" | "revoked" | "unknown"
  owner: string, tags: string[], segments: string[],
  conversationCount: number, // 0 until conversations exist
  lastSeenAt: string | null,
  createdAt: string, updatedAt: string
}
UpsertContactRequest = {
  externalId?: string, name: string, email?: string, phone?: string,
  primaryChannel?: string, status?: string, consent?: string, owner?: string,
  tags?: string[], segments?: string[]
}
```

## AI Chat (conversations, streaming, tracing)

> Interactive chat with an agent: the agent version's model, prompt and tool capabilities drive an LLM loop with tool execution (`tool_runs` audited like every other invocation). Streaming lives in the `api` service as a deliberate exception to the api/worker split (interactive latency; see DECISIONS-PENDING). Every provider call is traced into `llm_calls` with tokens, latency and USD cost from `model_prices` (`costUsd` is `null` when no price row exists — never guessed).

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/conversations` | — | `200` → `Conversation[]` |
| `POST /api/v1/conversations` | `{agentId, title?}` | `201` → `Conversation` \| `400` unknown agent |
| `GET /api/v1/conversations/{id}` | — | `200` → `Conversation` \| `404` |
| `PATCH /api/v1/conversations/{id}` | `{title?, status?}` | `200` → `Conversation` \| `404` |
| `DELETE /api/v1/conversations/{id}` | — | `200` → `{"status":"archived"}` \| `404` (soft delete) |
| `GET /api/v1/conversations/{id}/messages` | — | `200` → `ChatMessage[]` (chronological) \| `404` |
| `POST /api/v1/conversations/{id}/messages` | `{content}` | `200` → **SSE stream** (below) \| `404` \| `409` conversation archived |

```ts
Conversation = {
  id: string, workspaceId: string, agentId: string, title: string,
  status: string,            // "active" | "archived"
  createdAt: string, updatedAt: string
}
ChatMessage = {
  id: string, conversationId: string,
  role: string,              // "user" | "assistant" | "tool"
  contentJson: Part[],
  model: string | null,      // assistant messages: "<provider>/<model>"
  stopReason: string | null, // assistant messages: "end_turn" | "tool_use" | "max_tokens" | ...
  inputTokens: number | null, outputTokens: number | null,
  createdAt: string
}
Part =
  | { type: "text", text: string }
  | { type: "tool_use", id: string, name: string, input: unknown }
  | { type: "tool_result", toolUseId: string, content: unknown, isError?: boolean }
```

### SSE stream (`POST /conversations/{id}/messages`)

`Content-Type: text/event-stream`. The user message is persisted **before** the stream starts. Events (`event:` + `data:` JSON), with a `: heartbeat` comment every 15s:

| Event | Data | Meaning |
|---|---|---|
| `message_start` | `{id, role: "assistant", model}` | an assistant message begins (one per LLM step) |
| `text_delta` | `{delta}` | streamed text chunk |
| `tool_use_start` | `{id, name}` | the model started calling a tool |
| `tool_result` | `{toolUseId, name, input, content, isError}` | tool executed (also persisted as a `tool` message) |
| `usage` | `{model, inputTokens, outputTokens, costUsd}` | per provider call, after it completes |
| `message_end` | `{id, stopReason}` | assistant message persisted |
| `error` | `{error}` | terminal failure; the stream closes after this |

The loop runs up to the agent version's `maxSteps`: `assistant(tool_use) → tool_result → assistant(...)`. All messages are persisted as completed rows (no partials); reconnect by re-fetching `GET /messages`.

### Native tool `kb_search` (knowledge-base capabilities)

Attaching `knowledge_base` capabilities to an agent version (see Agents § capabilities) automatically exposes the platform-native `kb_search` tool to that agent, **restricted to the attached KBs** — the restriction is injected server-side and cannot be widened by the model. The system prompt does not change; the tool is declared like any other and its results stream/persist as normal `tool_result` events (SSE contract unchanged).

- Input (model-facing): `{ query: string, knowledgeBaseId?: string, topK?: number }` — `topK` default 8, max 20. If `knowledgeBaseId` is omitted, all attached KBs are searched (hybrid RRF per KB) and results are merged by fused score; if present, it must be one of the attached KBs or the call fails as a tool error (the turn continues). The KB scope travels in a reserved argument the server always overwrites — a model-supplied scope is discarded, and with no attached KBs the call always fails as a tool error.
- Result content: `{ results: { knowledgeBaseId, documentId, documentName, chunkId, chunkIndex, score, content }[] }`.
- Executions are audited in `tool_runs` like every other tool. `kb_search` appears in the tools catalog as a read-only platform row (`invocationType: "internal"`, synced from code at boot).

## Audit events (global)

Read-only feed; rows are written server-side by domain mutations: agents, tools, ocr (extractors/bindings), skills, channels, mcp-servers, knowledge-bases, and contacts write on create/update/delete. Prompts keep their own dedicated audit endpoints (`/api/v1/prompts/{id}/audit`).

| Method & path | Request | Response |
|---|---|---|
| `GET /api/v1/audit-events` | optional query: `resource_type`, `action`, `limit` (default 100, max 500) | `200` → `AuditEvent[]` |

```ts
AuditEvent = {
  id: string, workspaceId: string,
  actorId: string, actorEmail: string,     // from X-Actor-ID / X-Actor-Email until auth lands
  action: string,            // "created" | "updated" | "deleted" | "executed" | "failed" | "authenticated"
  resourceType: string,      // "agent" | "skill" | "prompt" | "tool" | "ocr" | "knowledge_base" | "channel" | "mcp_server" | "contact" | "auth"
  resourceId: string, resourceName: string,
  severity: string,          // "info" | "warning" | "critical"
  requestId: string, ipAddress: string,
  payloadJson: unknown,
  createdAt: string
}
```

## Not implemented (do not consume)

Channel webhook ingestion. Each future endpoint will be documented here before it exists. (MCP test/discover, previously listed here, are implemented and documented in the MCP section.)
