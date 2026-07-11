# V1 Lessons: configuration-in-code, and how v2 avoids it

Status: **adopted as design principle** — 2026-07-10
Companion docs: [architecture.md](./architecture.md), [ocr-redesign.md](./ocr-redesign.md), [tools-redesign.md](./tools-redesign.md).

V2 is **business-domain-agnostic by design**: it must serve any industry and any business domain, not one client. V1 (`../ai-platform`) was built around a single client (Cashea), and its client-specific logic — collections taxonomies, payment metrics, daily reports, message copy — **is not ported to v2**. What v2 ports instead is the *generic capability* each of those hardcodings was compensating for.

This doc catalogs where v1's coupling lives (with evidence), the root pattern, and the rules v2 adopts against it.

---

## 1. What v1 got right (for the record)

The core of v1 is healthy: the agent graph (`Agent`/`AgentNode`/`AgentEdge`), the skills runtime, and channel configuration (`Channel.config`) are DB-driven. The disease is concentrated in the seven foci below — plus OCR and tools, covered in their own docs.

## 2. The seven foci

| # | Focus | Evidence (in `../ai-platform/backend`) | Severity |
|---|---|---|---|
| 1 | **Client business domain as code.** An entire collections/dispositions domain: 18 official non-payment reasons, a full WhatsApp-collections outcome taxonomy mapped to the client's internal BFF, a hardcoded client email. Business vocabulary that business teams change — each change is a PR + redeploy. | `cheo/agent/collections/disposition_service.py:39-206` | **High** |
| 2 | **Provisioning as an engineering operation.** `create_organization` only inserts a row. A working org requires: per-org Python folders with tool/OCR lists, PR + redeploy, prompts uploaded to the tracing SaaS by hand, then seeds run from a **hidden setup URL** ("no nav link", per the seeds README). Root cause of the same client fragmenting into 5 out-of-sync orgs. | `api/v1/endpoints/platform/organizations.py:108`, `scripts/README_seeds.md` | **High** |
| 3 | **Single-tenant report engine.** Daily report with client org/workspace/Slack channel wired in an `_ENV_SCOPE` dict; report sections assume the client's payments business. A comment admits it: "Promote to settings if/when a second workspace is added". | `cheo/reporting/daily.py:47-68,130-134` | Medium-high |
| 4 | **Fixed metrics catalog.** 26 Python classes registered at import time; no create endpoint; ~6 metrics only meaningful for the client's payments flow; and a **global** `BUSINESS_TIMEZONE = "America/Caracas"` for the whole platform. | `cheo/metrics/registry.py`, `metrics/implementations/payments_*.py`, `metrics/filters.py:31` | Medium |
| 5 | **Business copy and schedules in code/infra.** Follow-up nudge templates (Spanish message copy) as Python string defaults; closure sweeps as **cron expressions in Terraform** (`0 20 * * *`, `30 1 * * *`, VET) — changing a business schedule is an infra apply. Partially mitigated by `channel.config` overrides. | `cheo/core/followup.py:144-157`, `infra/environments/prod/main.tf:327-349` | Medium |
| 6 | **Dual source of truth for prompt/skill authoring.** A per-org markdown tree in the repo (`agents/<client>/.../skills/*.md`) that no code imports — manually synced to the tracing SaaS. Runtime reads DB; authoring goes through the repo. | `cheo/agent/agents/cashea-atc/**` | Medium |
| 7 | **Fixed RAG plumbing.** One global vector schema, one embedding model (`text-embedding-3-large`), fixed chunking (500/50) as module constants — not tunable per tenant. | `cheo/knowledge/vespa/schema.py`, `knowledge/sync/{chunker,embedder}.py` | Low-medium |

## 3. The root pattern

All seven (plus OCR and tools) are one disease: **business vocabulary and content live in Python constants, and onboarding a tenant touches the repo.** Dispositions, message copy, schedules, metric definitions, report scope, timezone — all of it is data that non-engineers own, stored where only engineers can change it.

## 4. Rules v2 adopts

1. **No client domain in platform code.** The platform ships capabilities (taxonomies, templates, schedules, metrics); tenants fill them with their business. If a feature only makes sense for one industry, it is modeled as tenant configuration of a generic capability — or it doesn't ship.
2. **Every business vocabulary is a per-workspace table.** Disposition catalogs, classification taxonomies, message templates, schedules — rows, not constants. (Same rule that drives [ocr-redesign.md](./ocr-redesign.md) §2.1 and [tools-redesign.md](./tools-redesign.md) §2.)
3. **Every platform default is an overridable row, never a constant.** Platform-scoped rows (`visibility='platform'`) that workspaces override — including business timezone, which is a workspace attribute, not a global.
4. **Creating a workspace yields a working tenant with zero code steps.** Platform defaults + native catalog sync make a fresh workspace functional immediately. No per-org folders, no hidden URLs, no manual prompt uploads, no redeploys.

## 5. What this means for the v2 roadmap

- **Collections/dispositions is not ported.** The generic capability underneath it — per-workspace outcome taxonomies that agents can record against, with webhook/tool delivery to the tenant's systems — is a candidate feature, designed industry-neutral or not at all.
- **Reports and metrics become configurable engines**: metric definitions and report composition (sections, thresholds, destinations, schedule) as per-workspace data. Neither exists in the current v2 feature set — roadmap gap, noted.
- **Follow-up cadences, templates, and schedules** are workspace data evaluated by one generic scheduler — never Terraform.
- **Prompt/skill authoring** is already solved by v2's design: the UI is the authoring surface, Postgres is the source of truth, the git mirror provides versioning ([architecture.md](./architecture.md) §7).
- **RAG settings** (embedding model, chunking, index parameters) are per-KB configuration — see the vector-store decision in [architecture.md](./architecture.md) §10.
