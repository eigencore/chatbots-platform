"""Streaming chat endpoint (SSE) — tokens as they are generated.

``agent.respond(stream=True)`` runs the loop with an observer that emits token
deltas; here we bridge that to Server-Sent Events. The turn runs as a background
task pushing events into a queue; the SSE generator drains it and yields
``session`` (the id, first, so the client can continue the thread), ``delta``
(live text), ``tool`` (transparency), then a terminal ``done`` (full reply) or
``error``.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import anthropic
import structlog
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from agent.app import Agent
from service.api.v1.chat import ChatRequest
from service.core.agent import get_agent

log = structlog.get_logger()

router = APIRouter(tags=["chat"])

_DONE = object()  # sentinel: the turn finished producing events


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/chat/stream")
async def chat_stream(
    req: ChatRequest,
    agent: Agent = Depends(get_agent),
) -> StreamingResponse:
    # New conversation → mint a session up front (before any bytes are streamed).
    session_id = req.session_id or await agent.start_session()
    queue: asyncio.Queue[Any] = asyncio.Queue()

    def observer(kind: str, event: dict[str, Any]) -> None:
        # Runs inside the loop's streaming read; hand deltas to the SSE side.
        if kind == "text":
            queue.put_nowait(("delta", event["delta"]))
        elif kind == "tool":
            # Surface the tool call for transparency: name + args + a short
            # preview of the result (the full result stays inside the loop).
            queue.put_nowait(
                (
                    "tool",
                    {
                        "tool": event["tool"],
                        "args": event["args"],
                        "output": event["output"][:500],
                    },
                )
            )
        elif kind == "limit_reached":
            queue.put_nowait(("limit_reached", event))

    async def drive() -> None:
        try:
            result = await agent.respond(
                session_id,
                req.message,
                observer=observer,
                source="api",
                stream=True,
                context=req.context.model_dump() if req.context else None,
            )
            queue.put_nowait(("done", result.reply))
        except anthropic.APIError as exc:
            # Mid-stream: headers are already sent, so surface the failure as an
            # SSE event (never a raw trace) instead of a 502.
            log.error("llm.provider_error", error=str(exc), path="/v1/chat/stream")
            queue.put_nowait(("error", "The assistant is temporarily unavailable."))
        except Exception as exc:
            # Any non-provider failure must not break the stream silently — emit
            # an opaque error event and log the detail server-side.
            log.error(
                "chat_stream.unexpected_error",
                error=str(exc),
                path="/v1/chat/stream",
            )
            queue.put_nowait(("error", "Something went wrong while streaming."))
        finally:
            queue.put_nowait(_DONE)

    async def events() -> AsyncIterator[str]:
        # First frame: the session id, so the client can continue this thread.
        yield _sse("session", {"session_id": str(session_id)})
        task = asyncio.create_task(drive())
        try:
            while True:
                item = await queue.get()
                if item is _DONE:
                    break
                kind, payload = item
                yield _sse(kind, payload)
        finally:
            # Client disconnected (or generator closed): cancel the turn so it
            # stops calling the provider — burning tokens after the client is
            # gone is costly on Cloud Run.
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    return StreamingResponse(events(), media_type="text/event-stream")
