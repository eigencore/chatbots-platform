# Tools Redesign: declarative first, code last

Status: **proposed** — 2026-07-10
Companion docs: [architecture.md](./architecture.md), [ocr-redesign.md](./ocr-redesign.md). Existing v2 schema: `backend/migrations/000001_initial_domain.sql` (`tools`, `tool_versions`, `tool_bindings`).

V1's tools suffer the same disease as its OCR layer: every tool is a hardcoded Python class inside the agent service (`../ai-platform/backend/cheo/agent/tools/implementations/`), coupled to a single client's APIs (e.g. `validate_payment_from_image_tool.py` calls Cashea's payments API directly). Adding or changing a tool requires engineering work and a redeploy. This doc defines the v2 model.

---

## 1. Design: four tool types, one catalog

The v2 `tool_versions` schema already models most of what is needed: `input_schema_json` / `output_schema_json`, `invocation_type`, `auth_mode` + `secret_ref`, `timeout_ms`, `retry_policy_json`. The types:

| Type | `invocation_type` | Defined by | Examples |
|---|---|---|---|
| **Declarative HTTP** | `http` | Tenant, from the UI, no code | validate a payment, look up an order, query a CRM |
| **JS expressions** | (column on the version) | Tenant, pure snippets, no I/O | transform a response, map/derive arguments |
| **Native catalog** | `internal` | Platform, in Go, registry → DB sync | KB search, escalate to human, run OCR extractor, schedule follow-up |
| **MCP** | `mcp` | Tenant / third parties, hosted externally | complex client-owned logic, ecosystem servers |

**Platform-hosted custom code (a sandboxed TS runner) is explicitly deferred** — see §6.

## 2. Declarative HTTP tools (covers ~80% of v1's tools)

A tool version's `invocation_config_json` fully describes the call:

- Method, URL with templates (`{{args.order_id}}`), headers, body template.
- Auth injected from `secret_ref` (Secret Manager reference — the raw value never appears in config, logs, or UI).
- Response transform: a JSONata (or jq) expression selecting/renaming fields before the result reaches the LLM.
- `input_schema_json` doubles as the LLM tool-use schema and as validation of the model's arguments.

Editable by a non-technical user, versioned, no redeploy. Most v1 tools — including the Cashea payment validation — become rows of this type.

## 3. JS expressions (glue, no I/O)

Where templates fall short, a version can carry small pure-function JS snippets (argument mapping, response shaping). Execution: **goja** (pure-Go JS interpreter) in-process, with:

- **No I/O APIs exposed** — no fetch, fs, timers, env. Input data in, JSON out. This keeps the escape surface minimal (the vm2/n8n sandbox-escape history is the cautionary tale for anything richer).
- Hard time limit (context interrupt) and memory cap per evaluation.

This is the equivalent of n8n's `{{ }}` expressions, not a code runtime.

## 4. Native catalog tools (`internal`)

Tools that touch platform internals and therefore must be code: knowledge-base search, OCR extractor invocation, escalate/close/snooze conversation, schedule follow-ups, contact history lookup.

The central rule — learned from v1's OCR catalog, which had two divergent sources of truth: **code declares, the database reflects, one direction only.**

- Each native tool is a Go implementation registered in a registry (`map[slug]NativeTool`) with its input/output schemas declared next to the code.
- On startup, an **idempotent sync** upserts the registry into the catalog tables (`invocation_type='internal'`). Native tools appear in the UI like any other tool, get real versions (schema change in code → new version row), and can never drift from a second hand-maintained list.
- Tenants cannot edit the implementation but bind and configure per workspace (`tool_bindings.policy_json`, enabled, tool-exposed config parameters).

**Open schema question:** `tools.workspace_id` is `NOT NULL`; catalog tools need platform scope. Preferred: an explicit `visibility` flag (`platform` | `workspace`) over a nullable column or a reserved workspace.

## 5. MCP as the extensibility boundary

MCP is for tools whose code the platform should not host: a client's own services or ecosystem servers. The platform registers the server (`invocation_type='mcp'`, `capability_type='mcp_server'` already exists in `agent_capabilities`) and its tools surface in the workspace catalog.

Native platform tools are **not** routed through MCP — that would add a network hop, another process to operate, and auth between the platform and itself, while bypassing native versioning/audit, all to speak a third-party protocol with ourselves.

## 6. Deferred: platform-hosted custom code

Full custom code tools (TS with I/O) are the top of the effort/risk curve: sandboxing multi-tenant untrusted code, SSRF protection (GCP metadata server, private ranges), egress allowlists, per-execution quotas. Deferred until demand proves it. Until then:

- The answer to "I need custom code with I/O" is **host it as an MCP server** — the code runs on the client's infrastructure and the sandboxing problem stays theirs.
- If/when platform-hosted code is justified, the evaluated direction is an out-of-process **Deno runner service** (native TS, capability-based permission flags computed from tool config, gVisor isolation on Cloud Run) — or WASM via wazero. The execution contract (code + args in, JSON out) is identical either way, so this slots in later without breaking the model.

## 7. Cross-cutting requirements

1. **`tool_runs` audit table** (missing from the current schema): every execution persists scrubbed args, result, latency, cost attribution, and the calling agent/conversation — same `Definition → Version → Binding → Run` pattern as the rest of the platform. Feeds the usage ledger ([architecture.md §8](./architecture.md)).
2. **Secrets**: referenced as `{{secrets.NAME}}`, resolved at execution time, scrubbed from logs, never listable from tool config.
3. **Git mirror**: tool definitions (config + expressions) are versioned through the existing prompt git-mirror mechanism (`backend/internal/prompts/git.go`, generalized), giving diffs and an audit trail per edit.
4. **Per-tenant quotas**: executions/min and budget caps enforced at the binding level.
