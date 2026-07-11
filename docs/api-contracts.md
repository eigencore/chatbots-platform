# API Contracts

Status: **living document** — seeded 2026-07-10 from the implemented backend code.
Owner: **backend agent**. Every new or changed endpoint is documented here BEFORE implementation. The frontend consumes ONLY what is documented here — if an endpoint is not in this file, it does not exist.

Verified against: `backend/internal/httpapi/server.go` (routes), `internal/*/model.go` (shapes), `internal/apijson/respond.go` (errors).

---

## Conventions

- **Base URL:** `http://localhost:18080` in local dev (frontend: `VITE_API_BASE_URL`). All domain routes are under `/api/v1`.
- **Workspace scoping:** header `X-Workspace-ID: <id>` (fallback: query `workspace_id`; default `"default"`). Send it on every domain request.
- **Actor (prompts audit):** headers `X-Actor-ID` and `X-Actor-Email`. Defaults: `local-dev` / `local-dev@chatbots-platform.local`. (Temporary until auth lands.)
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
  status: string,            // "draft" | "active" | "archived" | "deleted"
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

## Not implemented (do not consume)

skills, channels, mcp-servers, knowledge-bases, contacts, ai-chat, global audit-logs, organizations/workspaces management, auth. These arrive in backend Phases 1–3; each will be documented here before its endpoints exist.
