"""Trace — one trace per turn (the LLM-Ops box, first step).

The same loop events fan out to up to three sinks:

1. **JSONL, when a trace dir is set (dev):** every turn appends readable lines to
   ``<TRACE_DIR>/<date>.jsonl`` — "what happened, in order", open the file and
   read the agent's mind. Zero dependencies. The container filesystem is
   ephemeral on Cloud Run, so this is a local-dev artifact; in prod point
   ``TRACE_DIR`` at ``/tmp`` or leave it unset.

2. **structlog → stdout, always on (serverless addition):** the same events as
   structured log lines. This is the *durable* path under Cloud Run — stdout is
   collected by Cloud Logging and survives instance recycling, unlike the JSONL
   file. Waku has no equivalent (a local CLI just keeps the file).

3. **OpenTelemetry spans, when OTEL_EXPORTER_OTLP_ENDPOINT is set (prod):** the
   same events as a span tree any OTel backend can render — a local Phoenix
   (``localhost:4317``) or Langfuse cloud (it speaks OTel; point the endpoint +
   auth headers there). The instrumentation below doesn't know or care which.

Provider-neutral by construction (CLAUDE.md §4): the brain never reads
``service.Settings``. The transport builds a :class:`TracerConfig` from its own
settings and injects it — the same pattern as ``MemoryConfig`` / ``DatabaseConfig``.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import structlog

from agent.observability import LoopEvent, Observer

_log = structlog.get_logger("agent.trace")
# A dedicated logger for spend, so token usage can be filtered/aggregated apart
# from the general trace stream (e.g. a Cloud Logging log-based metric on cost).
_usage_log = structlog.get_logger("agent.usage")


def _now() -> str:
    """UTC timestamp, millisecond precision, ISO-8601 — the ``ts`` on every trace
    record. Always UTC so events from different Cloud Run instances are directly
    comparable, regardless of each instance's local zone."""
    return datetime.now(UTC).isoformat(timespec="milliseconds")


@dataclass(frozen=True, slots=True)
class TracerConfig:
    """Tuning for the tracer, injected by the transport (never read from the
    service ``Settings`` directly — CLAUDE.md §4).

    ``model`` / ``provider`` are stamped onto ``llm`` events so a trace records
    which brain answered. ``trace_dir`` is where the local JSONL lands
    (``None`` → JSONL sink off, stdout/OTel only). ``otel_endpoint`` turns the
    span export on when set (``None`` / "" → off).
    """

    model: str
    provider: str = "anthropic"
    trace_dir: Path | None = None
    otel_endpoint: str | None = None


class Tracer:
    """Doubles as a loop Observer: pass ``tracer.event`` anywhere an observer
    goes and every loop step lands in the trace."""

    def __init__(self, config: TracerConfig) -> None:
        self._config = config
        # Divergence from Waku: Waku freezes ``self.path = .../{today}.jsonl`` in
        # the constructor — fine for a short-lived CLI, wrong for a server that
        # lives for days (the filename would stick to the boot date). We store
        # the *directory* here and resolve the dated filename per write instead.
        self._trace_dir = config.trace_dir
        if self._trace_dir is not None:
            # Best-effort, once at boot: create the dir. On a read-only FS this
            # raises loudly here rather than failing silently every turn — point
            # TRACE_DIR at a writable path (e.g. /tmp) or leave it unset.
            self._trace_dir.mkdir(parents=True, exist_ok=True)
        # Set before _init_otel so the attribute always exists (end_turn flushes
        # it). _init_otel overwrites it with the real provider when OTel is on.
        self._otel_provider: Any = None
        self._otel_tracer = self._init_otel(config.otel_endpoint)
        # The current root span (opened inside ``turn()``), so per-event spans
        # nest under it. ``Any`` because the OTel Span type is optional at import.
        self._span_ctx: Any = None

    def _init_otel(self, endpoint: str | None) -> Any:
        """Wire OTel only if an endpoint is set AND the optional deps are
        installed. Missing deps degrade to JSONL + stdout, never a crash —
        tracing is never allowed to take the service down."""
        if not endpoint:
            return None
        try:
            from opentelemetry import trace
            from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (
                OTLPSpanExporter,
            )
            from opentelemetry.sdk.resources import Resource
            from opentelemetry.sdk.trace import TracerProvider
            from opentelemetry.sdk.trace.export import BatchSpanProcessor
        except ImportError:
            _log.warning(
                "tracing.otel_deps_missing",
                hint="OTEL endpoint set but opentelemetry not installed; "
                "JSONL + stdout tracing still on.",
            )
            return None
        provider = TracerProvider(
            resource=Resource.create({"service.name": "agent-service"})
        )
        provider.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint, insecure=True))
        )
        trace.set_tracer_provider(provider)
        self._otel_provider = provider
        return trace.get_tracer("agent-service")

    def _write(self, record: dict[str, Any]) -> None:
        """Fan one trace record to the durable stdout sink and, when a trace dir
        is configured, append it to today's JSONL file.

        Divergence from Waku: the JSONL filename is resolved *per write*
        (``<dir>/<date>.jsonl``), not frozen at construction — a server runs
        across midnight, so the date must be current at write time. And the whole
        JSONL sink is optional: with ``trace_dir=None`` we emit to stdout only
        (the Cloud Run default), never touching the filesystem.
        """
        record["ts"] = _now()
        # Sink 1 — structlog → stdout: the durable path under Cloud Run (collected
        # by Cloud Logging, survives instance recycling). Always on.
        _log.info("trace", **record)
        # Sink 2 — local JSONL, dev only. Skipped entirely when no dir is set.
        if self._trace_dir is None:
            return
        path = self._trace_dir / f"{datetime.now(UTC):%Y-%m-%d}.jsonl"
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")

    def _record_usage(self, event: LoopEvent) -> None:
        """One LLM call's token usage — the running record of what was spent.

        Dual sink, same as the trace stream but to a dedicated ``usage.jsonl``
        ledger so spend can be aggregated apart from traces:

        - **stdout** (``agent.usage`` logger), always on: the durable path under
          Cloud Run — Cloud Logging retains it, and a Log Router sink can export
          it to a GCS bucket with zero app code.
        - **``usage.jsonl`` file**, only when a trace dir is set: dev-local by
          default, but bucket-ready — point ``TRACE_DIR`` at a mounted GCS bucket
          (Cloud Storage FUSE) and the ledger lands straight in the bucket.

        Langfuse (OTel) also captures usage on the ``llm`` span when enabled.
        Tokens are the ground truth; dollar cost is derived downstream from
        provider+model (pricing changes). A first-class Postgres ledger is a later
        decision (its own ADR)."""
        usage = event.get("usage", {})
        record: dict[str, Any] = {
            "provider": self._config.provider,
            "model": self._config.model,
            "kind": "loop",
            "input_tokens": usage.get("in", 0),
            "output_tokens": usage.get("out", 0),
        }
        # Sink 1 — stdout (structlog stamps its own timestamp).
        _usage_log.info("usage", **record)
        # Sink 2 — the JSONL ledger, dev-local or bucket-mounted. Off when unset.
        if self._trace_dir is None:
            return
        record["ts"] = _now()
        with (self._trace_dir / "usage.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")

    def event(self, kind: str, event: LoopEvent) -> None:
        if kind == "text":
            return  # streaming token deltas are for the live UI, not the trace
        if kind == "llm":
            self._record_usage(event)
            # stamp WHICH brain answered — a trace without the model is half a
            # trace once there's more than one model in play.
            event = {
                "provider": self._config.provider,
                "model": self._config.model,
                **event,
            }
        self._write({"type": kind, **event})
        if self._otel_tracer and self._span_ctx is not None:
            label = f"{kind}.{event.get('tool', event.get('decision', ''))}".rstrip(".")
            span_kind = {"llm": "LLM", "tool": "TOOL"}.get(kind, "CHAIN")
            with self._otel_tracer.start_as_current_span(
                label,
                attributes={
                    "openinference.span.kind": span_kind,
                    **{
                        f"agent.{k}": json.dumps(v, default=str)
                        for k, v in event.items()
                    },
                },
            ):
                pass

    @contextmanager
    def turn(self, user_message: str) -> Iterator[Tracer]:
        self._write({"type": "turn_start", "user_message": user_message})
        if self._otel_tracer:
            with self._otel_tracer.start_as_current_span(
                "agent_run",
                attributes={
                    "openinference.span.kind": "AGENT",
                    "agent.user_message": user_message,
                },
            ) as span:
                self._span_ctx = span
                try:
                    yield self
                finally:
                    self._span_ctx = None
        else:
            yield self

    def end_turn(self, reply: str, iterations: int) -> None:
        self._write({"type": "turn_end", "reply": reply, "iterations": iterations})
        if getattr(self, "_otel_provider", None):
            # flush per turn: the turn should survive even a killed process
            self._otel_provider.force_flush(timeout_millis=2000)


def compose(*observers: Observer | None) -> Observer:
    """Fan one loop event out to several observers (the caller's stream + the
    tracer + the gate-decision capture). Falsy entries — a caller that passed no
    observer — are dropped here, so the loop threads a single ``notify`` and
    doesn't null-check or know how many observers sit behind it."""
    active = [o for o in observers if o is not None]

    def fanout(kind: str, event: LoopEvent) -> None:
        for obs in active:
            obs(kind, event)

    return fanout
