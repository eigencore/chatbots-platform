# Decisions Pending / Logged

Reversible decisions taken by the backend agent where the design docs did not fully answer the question, plus open questions awaiting a real decision. Format: date, decision, rationale, how to reverse.

---

## Decided (reversible, logged)

### 2026-07-10 — Platform-scoped catalog rows: nullable `workspace_id` + CHECK

[tools-redesign.md §4](./tools-redesign.md) prefers an explicit `visibility` flag over "a nullable column or a reserved workspace", but a `visibility='platform'` row still needs a value for `workspace_id NOT NULL`. Migration `000003` combines the flag with the minimal mechanical consequence: `workspace_id` becomes nullable, and a CHECK constraint (`*_scope_consistency`) enforces `workspace` rows have a workspace and `platform` rows have none. A partial unique index keeps platform slugs unique. Reverse: drop the CHECK and restore NOT NULL (down migration does this).

### 2026-07-10 — Workspace timezone default: `UTC`

v1-lessons rule #3 makes timezone a workspace attribute but names no default. `UTC` is the only industry-neutral choice; tenants override at creation or via settings. Reverse: change the column default.

### 2026-07-10 — Migration runner: golang-migrate via docker-compose service

architecture.md §10 left goose vs golang-migrate open; the Phase 1 instructions chose golang-migrate. Wired as a `migrate` service (official image) that runs after Postgres is healthy and before the backend starts. In deploys it must run as a release step, not from the serving binary.

## Open (need a real decision)

- **Prompts audit unification** — every domain (agents, tools, ocr, skills, channels, mcp-servers, knowledge-bases, contacts) writes to `audit_events`; prompts keep their own dedicated `prompt_audit_events` + git mirror. Decide whether prompts should dual-write to the global feed.

- **pgvector index strategy** (HNSW vs IVFFlat, quantization, partitioning) — blocks KB search; storage CRUD can ship without it (architecture.md §10).
- **In-house LLM trace/span storage design** — blocks agent runtime observability (architecture.md §7).
- **Auth & RBAC** — blocks public exposure; actor headers remain the interim.
