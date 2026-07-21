"""Streaming chat endpoint (SSE) — tokens as they are generated.

`run_loop(stream=True)` emits deltas through the observer callback, but still
returns a single final result — that is *in-process* streaming, not HTTP
streaming. Here we bridge it: the loop runs as a background task and pushes each
delta into a queue; the Server-Sent Events generator drains the queue and yields
`delta` events live, then a terminal `done` (full reply) or `error` event.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import anthropic
import structlog
from anthropic import AsyncAnthropic
from anthropic.types import MessageParam
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from agent.loop.agent import run_loop
from agent.tools.registry import ToolRegistry
from service.api.v1.chat import DEFAULT_SYSTEM, ChatRequest
from service.core.config import Settings, get_settings
from service.core.llm import get_llm_client
from service.core.tooling import get_registry

log = structlog.get_logger()

router = APIRouter(tags=["chat"])

_DONE = object()  # sentinel: the loop finished producing events


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.post("/chat/stream")
async def chat_stream(
    req: ChatRequest,
    client: AsyncAnthropic = Depends(get_llm_client),
    settings: Settings = Depends(get_settings),
    tools: ToolRegistry = Depends(get_registry),
) -> StreamingResponse:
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
            # Lets the client tell a natural "done" apart from hitting the
            # iteration cap (the canned reply still arrives as `done` after).
            queue.put_nowait(("limit_reached", event))

    async def drive() -> None:
        messages: list[MessageParam] = [{"role": "user", "content": req.message}]
        try:
            result = await run_loop(
                client=client,
                model=settings.anthropic_chat_model,
                system=DEFAULT_SYSTEM,
                messages=messages,
                tools=tools,
                observer=observer,
                stream=True,
            )
            queue.put_nowait(("done", result.reply))
        except anthropic.APIError as exc:
            # Mid-stream: headers are already sent, so surface the failure as an
            # SSE event (never a raw trace) instead of a 502.
            log.error("llm.provider_error", error=str(exc), path="/v1/chat/stream")
            queue.put_nowait(("error", "The assistant is temporarily unavailable."))
        except Exception as exc:
            # Any non-provider failure (bug, config, transport) must not break
            # the stream silently — headers are already gone, so emit an opaque
            # error event and log the detail server-side.
            log.error(
                "chat_stream.unexpected_error",
                error=str(exc),
                path="/v1/chat/stream",
            )
            queue.put_nowait(("error", "Something went wrong while streaming."))
        finally:
            queue.put_nowait(_DONE)

    async def events() -> AsyncIterator[str]:
        task = asyncio.create_task(drive())
        try:
            while True:
                item = await queue.get()
                if item is _DONE:
                    break
                kind, payload = item
                yield _sse(kind, payload)
        finally:
            # Client disconnected (or generator closed): cancel the loop task so
            # it stops calling the provider. A bare ``gather`` would *wait* for
            # it, burning tokens after the client is gone — costly on Cloud Run.
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                # Expected: task.cancel() above surfaces as CancelledError here.
                # Swallow it so the generator closes cleanly on client teardown.
                pass

    return StreamingResponse(events(), media_type="text/event-stream")
