# CLAUDE.md — Agent Service (EigenCore Customer Support)

> Operating contract for anyone (human or agent) working in this repo.
> Read this before writing code. It overrides general habits where it conflicts.

---

## 1. What this service is

A **Customer Support agent** microservice for EigenCore.

- **Language / runtime:** Python 3.13, FastAPI (async), served by uvicorn.
- **Package manager:** `uv`.
- **LLM (reasoning):** Anthropic **Claude** via the official `anthropic` SDK. Model IDs live in config, never hardcoded (`ANTHROPIC_CHAT_MODEL`, `ANTHROPIC_FAST_MODEL`, `ANTHROPIC_CHAT_FALLBACK_MODEL`).
- **OCR (perception):** **Mistral OCR** (Document AI mode) — used *only* to extract text/fields from images. It does not make decisions.
- **Observability:** Langfuse (traces) + structlog (structured logs).
- **Deploy target:** GCP **Cloud Run**. **Right now we develop locally (with Docker).** The code must be deploy-ready but we do not depend on cloud infra to run or test.
- **Shape:** one microservice inside the `chatbots-platform` monorepo. The sibling Go `backend/` is being retired; this Python service is the new agent runtime.

**Guiding principle — `Agent = Model + Harness`.** The model *reasons*; the harness *guarantees*. Every business decision (approve a payment, issue a refund) is deterministic, testable code — never a free-text LLM judgment.

First business flow (not yet built): **payment validation from a receipt image** using Mistral OCR + deterministic rules.

---

## 2. Non-negotiable principles

These are the spine of the design. Do not violate them without an ADR that supersedes ADR-0001.

1. **The LLM never executes anything directly.** It returns structured tool calls. The harness: validates schema (pydantic) → checks permissions/risk → checks budget → executes with a timeout → injects the result back. Business logic lives in deterministic code.
2. **One agent, many tools, skills on demand.** No rigid input classifier routing to isolated sub-agents (that was v1's "Cheo bug"). Routing is implicit, turn by turn, with full context. Skills load a domain's *policy* only when it applies (progressive disclosure).
3. **Hard budgets per conversation.** Max turns, tool calls, and tokens. Exceeding a budget escalates to a human — it never silently truncates.
4. **Everything is traceable.** Every tool call, decision, and skill load lands in Langfuse under a trace ID bound to the conversation.
5. **Rippable harness.** No heavy agent framework. The loop is ~200 lines of our own code over the provider SDK. If we can't delete it in an afternoon, it's too clever.
6. **Escalation is a first-class result**, not an error. `needs_human` has its own flow.

---

## 3. Lessons inherited from the platform (`../docs`)

The v1 platform (`../ai-platform`) paid for these. Honor them here — see `../docs/v1-lessons.md` and `../docs/architecture.md`.

- **Never hold a DB connection while awaiting the LLM.** v1 exhausted its pool this way (2,651 HTTP 500s in one day; LLM calls take 6–30s). Every DB read/write is a short, per-statement pool call. No transaction spans a provider call.
- **Idempotency from day one.** Dedup payments by reference + image hash with a unique constraint. Assume every inbound message can be delivered twice.
- **Dead-letter, never HTTP 200 to hide a failure.** v1 dropped messages by acking errors. Failures must be visible and retryable.
- **Business-domain-agnostic core.** No client-specific logic baked into code paths. Tenant vocabulary/config is data, not constants.
- **Secrets in Secret Manager**, never in the service YAML or committed env files. Locally: `.env` (git-ignored).
- **No orchestration framework.** The platform already evaluated and rejected them (see `../docs/DECISIONS-PENDING.md`). Same call here — our own loop.

---

## 4. Repository layout

Actual layout today marked ✅; planned modules marked ⛔ (not built yet — do not assume they exist).

```
agent-service/
├── pyproject.toml              ✅ uv, ruff, mypy (strict), pytest-asyncio
├── .python-version             ✅ 3.13
├── Dockerfile                  ⛔ multi-stage, slim, non-root  (planned)
├── Makefile                    ⛔ dev / test / lint / types / eval  (planned)
├── src/agent/
│   ├── main.py                 ✅ (placeholder) → FastAPI app + entry webhooks
│   ├── core/
│   │   └── config.py           ✅ pydantic-settings, env-driven
│   ├── api/
│   │   ├── router.py           ✅ (empty) aggregate router
│   │   └── v1/health.py        ⚠️  currently `healt.py` (typo, see §9)
│   ├── harness/                ⛔ loop.py, context.py, budget.py,
│   │                              compaction.py, permissions.py
│   ├── llm/                    ⛔ client.py (provider wrapper), schemas.py
│   ├── tools/                  ⛔ registry.py, base.py, payment_validation/
│   ├── skills/                 ⛔ loader.py, payment_validation/SKILL.md
│   ├── sessions/               ⛔ store.py, models.py
│   └── observability/          ⛔ tracing.py (Langfuse), metrics.py
├── tests/                      ⛔ unit / integration / contract
├── evals/                      ⛔ datasets / graders / run_evals.py
└── docs/
    ├── ADR/                    ✅ architecture decision records (ADR-0001 lives here)
    └── runbook.md              ⛔ 3am playbook  (planned)
```

> Note: the pyproject package is `agent` (not `cs_agent`). Keep imports as `agent.*`.

**The harness loop, in words** (target design — see ADR-0001):
`receive message → load session (history + state) → build context (stable-first for prompt caching: system prompt → tool schemas → skill index → active skills → compacted history → new message) → call LLM → if tool call: validate schema → check risk → check budget → execute with timeout → inject result → loop; if text: reply → persist session + full trace.`

---

## 5. Working style (how I want you to operate)

Inherits the global config in `~/.claude/CLAUDE.md`. In this repo specifically:

### Engineering bar (non-negotiable)

Act as a top-tier software / AI engineer, and **always follow industry best practices** — no shortcuts, no "quick and dirty". **Every line of code is weighed against four axes — efficiency, security, scalability, and modularity — and the reasoning is made explicit.** Concretely, before writing or accepting code, ask:

- **Efficiency:** Is this the cheapest correct path? No needless I/O, allocations, or blocking calls on the hot path. Async for all external I/O. Prompt caching and budgets respected. Don't pay for work you don't need.
- **Security:** What is the trust boundary here? Validate all input at the edge (pydantic). Never leak secrets, internal config, stack traces, or PII in responses/logs. Least privilege. Treat every inbound message and every model output as untrusted. Money-moving actions are deterministic and audited.
- **Scalability:** Does this hold under Cloud Run autoscaling and concurrency? No shared mutable process state assumed. **No DB connection held across an LLM call.** Idempotent by design. Backpressure over unbounded work. Stateless request handling; state lives in the session store.
- **Modularity:** Is each piece small, single-responsibility, and replaceable? Clear seams and stable interfaces between layers (harness ↔ tools ↔ skills ↔ LLM client ↔ storage). Depend on abstractions, not concretions, so any part (LLM provider, session store, OCR engine) can be swapped or deleted without a rewrite. Code that is easy to delete over code that is merely easy to extend.

If a change trades one axis for another, say so and let me decide. "It works" is not the bar — it must be efficient, safe, scalable, and modular.

### Collaboration

- **Low autonomy, collaborative, step by step.** Do not do large changes in one shot. Confirm the goal and outline a plan before non-trivial work; wait for approval.
- **Explain decisions.** This project is also a teaching context — narrate *why*, name tradeoffs and risks, say when you're uncertain.
- **Ask before, never assume:** schema/migration changes, deleting or renaming files, new dependencies, anything touching auth/security, config/env changes, pushing to `main`.
- **Local-first.** Everything must run and be testable locally (Docker included). Do not introduce a hard dependency on cloud services to develop or run tests.
- Respond in the language I use (Spanish or English). Be concise; skip filler.

---

## 6. Conventions

- **Style:** `ruff` (line length 88, rules `E,F,I,UP`). Type hints everywhere; `mypy --strict` must pass (pydantic plugin on).
- **Validation:** `pydantic` / `pydantic-settings` at every boundary (API in, tool calls, config). Structured outputs over free-text parsing.
- **Async:** all external I/O (`anthropic`, Mistral, DB, HTTP) is async (`httpx` async). Use `context`/timeouts for cancellation.
- **Errors:** explicit, no silent failures. No bare `except`.
- **Prompts are code:** version them, keep prompt logic separate from business logic. Skills are ≤60 human-written lines — never 300-line LLM-generated files.
- **Logging:** structlog, structured. Log LLM inputs/outputs for debugging with **PII scrubbing**.
- **Commits:** Conventional Commits (`type(scope): description`). Small, focused. Review the diff before committing; ask me to review too. Never force-push `main`.

---

## 7. Commands

> Some tooling is planned (§4). Use `uv` directly until the Makefile lands.

```bash
uv sync --extra dev            # install (incl. dev tools)
uv run uvicorn agent.main:app --reload   # run API locally (once main.py is wired)
uv run ruff check src tests    # lint
uv run ruff format src tests   # format
uv run mypy src                # type-check (strict)
uv run pytest                  # tests (asyncio_mode=auto, testpaths=tests)
```

---

## 8. Testing & evals (three levels)

Testing strategy is part of the "robust base" — not an afterthought. **Rule of gold: every production bug becomes an eval case before it is fixed.**

- **Level 1 — deterministic tests** (pytest, CI, <30s): business rules with edge cases, pure harness logic (budget, compaction), contract tests that tool-call schemas don't break. No network.
- **Level 2 — component evals** (against the real LLM, pre-deploy): tool-selection eval (did the agent pick the right tool? — the Cheo lesson, block deploy under a data-defined threshold), extraction eval (anonymized receipts + ground truth, exact match per field), skill-adherence eval (LLM-as-judge on policy).
- **Level 3 — trajectory evals** (weekly + pre-major-release): full simulated conversations, adversarial (prompt injection, fake images).

Target: 80%+ coverage on business logic.

---

## 9. Current state & open decisions

**Do not implement past this line without confirming with me.** We are making the base robust first.

**Open architectural decisions (do NOT act on these yet):**
- **Database shape — UNDECIDED.** It will be **PostgreSQL**, but shared-schema (tenant_id columns) vs schema-per-tenant vs db-per-tenant is not decided. **Do not write migrations or ORM models** until this has an ADR. See `../docs/DECISIONS-PENDING.md` for how the platform frames tenancy.
- Session store backend (Firestore vs Postgres) — pending, tied to the DB decision.
- Inbound channel (WhatsApp / Web widget) specifics — later phase.

**Scaffold cleanups noted (need your OK before touching):**
- `src/agent/api/v1/healt.py` → should be `health.py` (typo).
- `httpx2>=2.7.0` in dev deps looks like a spurious/typo dependency.
- `README.md` is empty; `main.py` is still the hello-world placeholder.

---

## 10. Anti-patterns (already-paid lessons — do not repeat)

- ❌ Rigid input classifier → isolated sub-agents (the Cheo bug).
- ❌ Asking the LLM "is this payment valid?" — validation is code.
- ❌ A heavy agent framework for a 200-line loop we should own.
- ❌ LLM-generated 300-line `SKILL.md` files — 30–60 human lines, only where the agent actually errs.
- ❌ Evals "when there's time" — the dataset is built with the feature, not after the first incident.
- ❌ Manual deploys — the pipeline exists from Phase 0 or it never will.
- ❌ Holding a DB connection across an LLM call.

---

## 11. Pointers

- Architecture decisions: `docs/ADR/` (start at `0001-agent-architecture-harness.md`).
- Platform-wide lessons & decisions: `../docs/v1-lessons.md`, `../docs/architecture.md`, `../docs/DECISIONS-PENDING.md`.
- Runbook (3am): `docs/runbook.md` (planned).
