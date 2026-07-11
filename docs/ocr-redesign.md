# OCR Redesign: from code to configuration

Status: **proposed** — 2026-07-10
Companion doc: [architecture.md](./architecture.md). Existing v2 schema: `backend/migrations/000001_initial_domain.sql` (`ocr_extractors`, `ocr_extractor_versions`, `ocr_bindings`, `ocr_runs`).

V1's OCR layer was acknowledged as a patch: poor usability, no scalability path. This doc records why it failed (with evidence from `../ai-platform`) and the v2 design that replaces it.

---

## 1. Why v1 OCR failed

V1's "OCR" is not classical OCR — it is a wrapper over multimodal LLMs (OpenAI/Anthropic/Google) returning structured JSON via Pydantic models. The concept is sound (v2 keeps it). The implementation is not:

| Failure | Evidence (in `../ai-platform/backend`) |
|---|---|
| **Extractors are code, not configuration.** Adding one requires: Pydantic model + registry entry + Langfuse prompt + per-org Python folder edit + redeploy (a documented 6-step process). Non-technical users can only toggle existing extractors. | `cheo/agent/ocr/implementations/__init__.py`, `CLAUDE.md:194-201` |
| **Fake multi-tenancy:** which extractors each org has is declared in per-org Python folders keyed by cryptic readable IDs; the same client (Cashea) is fragmented across **five** out-of-sync org folders. | `cheo/agent/ocr/orgs/cashea-*/__init__.py` |
| **Two divergent sources of truth** for the catalog: the endpoint seed and the CLI seed produce different schemas, display names, and `trigger_classes` (CLI-seeded extractors never auto-fire because their trigger classes are empty). | `cheo/api/v1/endpoints/platform/ocr.py:294-459` vs `cheo/scripts/seed_ocrs.py:150-159` |
| **Taxonomy bug admitted in a comment:** the classifier emits `payment_receipt` but most extractors trigger on `["voucher","receipt"]` — they never match. One extractor was patched with a comment warning that the lists must be kept aligned by hand. | `ocr.py:406-410` |
| **Single-client domain hardcoded:** Venezuelan bank enums, 4-digit bank codes, date formats, and direct calls to Cashea's payments API baked into field descriptions and tools. Zero generality (no ID documents, invoices, other countries). | `implementations/__init__.py:48-112`, `validate_payment_from_image_tool.py` |
| **Embedded, not a service:** lives inside the agent backend; the sync (playground) path re-imports private functions from the async (Pub/Sub) module — duplicated pipeline. | `cheo/agent/ocr/`, `runner_chat.py:350-378` |
| **No resilience:** no retries with backoff; HTTP 200 returned on failure to suppress Pub/Sub retries; all-providers-fail leaves the run dead. Structural race between agent execution and pending OCR results. | `process_image.py:205-234,580,669` |
| **No business metrics:** no cost per document, no accuracy/ground truth, self-reported `confidence` ignored (no gating). Debug `logger.error` traces and a `_DEPLOY_MARKER` left in production. | `process_image.py:319-368`, `usage_persist.py` |

## 2. V2 design

The v2 schema already models the right shape — `Definition → Version → Binding → Run` with `workspace_id` scoping. The design below fills in semantics and the missing execution layer.

### 2.1 Extractor = JSON Schema in the database, zero code

An extractor version is pure data:

- **Fields to extract**, defined from the UI: name, type, required, and a natural-language description per field. The description is where domain logic lives ("4-digit Venezuelan bank code, e.g. 0191 = BNC") — editable by a non-technical user.
- Stored as a **JSON Schema** in `ocr_extractor_versions`, passed directly to the multimodal LLM as a structured-output schema (tool use / `response_schema` depending on provider).
- Creating a new extractor goes from 6 steps + redeploy to **one form**. Any tenant can define extractors for any document type — this single change removes v1's per-org Python folders, its master hardcoded catalog, and its Cashea-only coupling.

Prompt text (instructions preamble) is a column on the version, versioned with it. No external prompt-management dependency (see [architecture.md §7](./architecture.md) — no Langfuse).

### 2.2 One source of truth, taxonomy by construction

- The catalog is Postgres. Period. No parallel code registries, no seed divergence.
- The **classifier taxonomy** (`payment_receipt`, `id_document`, `invoice`, …) is a first-class table per workspace (with platform defaults). `ocr_bindings.trigger_classes` references it — v1's "trigger list silently doesn't match what the classifier emits" bug becomes structurally impossible.
- The classifier itself is just another extractor (a platform-provided one), so it is versioned, testable, and per-tenant overridable like everything else.

### 2.3 Execution in the worker

`ocr_runs` currently get enqueued (`queued`) and never processed — the missing consumer is the `worker` service ([architecture.md §3](./architecture.md)):

- Runs flow through **Cloud Tasks** (bounded concurrency, retries with exponential backoff, DLQ). No fake-200s: a failed run is retried, then dead-lettered with an alert, and its status reflects reality (`queued → running → succeeded | failed | dead_lettered`).
- **Provider fallback chain** preserved from v1 (its one good resilience idea): ordered providers per binding; on provider failure, cascade before failing the run.
- **Idempotent by operation ID** — re-delivered tasks don't double-process or double-charge.
- Agent-vs-OCR race handled by contract, not patches: an agent turn that depends on a pending run awaits its completion event (`run.completed` → resume with debounce), and the run row is the single state machine both sides read.

### 2.4 Metrics and confidence gating

Per run, persisted on `ocr_runs` (columns largely exist): latency per extractor **and per provider attempt**, tokens, and **computed USD cost per document** (tokens × per-model price table — feeds the platform `usage` ledger, [architecture.md §8](./architecture.md)).

`confidence` becomes functional: each binding has an optional threshold; below it, the run is flagged `needs_review` instead of being silently trusted (v1 ignored confidence entirely and validated payments on "amount > 0").

### 2.5 Lightweight evals

Per extractor, a small labeled dataset (10–50 documents with expected field values) stored per workspace. Publishing a new extractor version runs the dataset and reports field-level accuracy vs the previous version — the safety net that makes "extractors as user-editable config" trustworthy. The v2 frontend's OCR playground (A/B model comparison) is the seed of this UI.

## 3. What this unlocks

- Non-technical users create and iterate extractors for **any** document type — receipts today, ID documents/invoices tomorrow — without engineering involvement.
- True multi-tenancy: extractor definitions, taxonomy, thresholds, and provider order are all per-workspace rows.
- OCR scales independently of the API (worker autoscaling on queue depth) and fails loudly instead of silently.

## 4. Open questions

- **Human review queue UX** for `needs_review` runs — where does it live (OCR page vs a general review inbox)?
- **Eval dataset storage** — DB rows vs GCS objects for the labeled documents; PII handling for stored samples.
- **Structured-output drift**: multimodal providers occasionally return schema-invalid output; define the repair strategy (re-ask vs strict-mode reject vs post-validation).
- **Image retention policy** — v1 used a 90-day GCS lifecycle; confirm per-tenant configurability and PII constraints.
