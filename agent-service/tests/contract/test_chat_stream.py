"""Contract tests for POST /v1/chat/stream (SSE, deterministic, no network).

A fake client with a working `messages.stream` feeds the loop canned deltas; we
assert they arrive as SSE `delta` events plus a terminal `done`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from anthropic.types import Message, TextBlock, ToolUseBlock, Usage

from agent.tools import build_registry
from agent.tools.registry import ToolRegistry
from service.core.llm import get_llm_client
from service.core.tooling import get_registry
from service.main import create_app


def _final(text: str) -> Message:
    return Message(
        id="msg_fake",
        type="message",
        role="assistant",
        model="claude-test",
        content=[TextBlock(type="text", text=text, citations=None)],
        stop_reason="end_turn",
        stop_sequence=None,
        usage=Usage(input_tokens=1, output_tokens=1),
    )


class _FakeStream:
    def __init__(self, deltas: list[str], final: Message) -> None:
        self._deltas = deltas
        self._final = final

    async def __aenter__(self) -> _FakeStream:
        return self

    async def __aexit__(self, *exc: object) -> bool:
        return False

    @property
    def text_stream(self) -> AsyncIterator[str]:
        async def _gen() -> AsyncIterator[str]:
            for delta in self._deltas:
                yield delta

        return _gen()

    async def get_final_message(self) -> Message:
        return self._final


class _FakeMessages:
    def stream(self, **kwargs: Any) -> _FakeStream:
        return _FakeStream(["Hola", " mundo"], _final("Hola mundo"))


class _FakeClient:
    def __init__(self) -> None:
        self.messages = _FakeMessages()


@pytest.fixture
async def stream_client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    app.dependency_overrides[get_llm_client] = _FakeClient
    app.dependency_overrides[get_registry] = ToolRegistry
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_chat_stream_emits_sse_deltas(stream_client: httpx.AsyncClient) -> None:
    body = ""
    async with stream_client.stream(
        "POST", "/v1/chat/stream", json={"message": "hola"}
    ) as resp:
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        async for chunk in resp.aiter_text():
            body += chunk

    # tokens arrived live as SSE delta events...
    assert "event: delta" in body
    assert "Hola" in body
    assert "mundo" in body
    # ...followed by a terminal done event carrying the full reply
    assert "event: done" in body
    assert "Hola mundo" in body


# ---- non-provider failure mid-stream → SSE error event, not a broken stream


class _CrashStream:
    async def __aenter__(self) -> _CrashStream:
        # A non-provider, non-network error (e.g. an SDK bug). Must not crash the
        # stream silently; drive()'s broad handler turns it into an SSE event.
        raise RuntimeError("sdk blew up")

    async def __aexit__(self, *exc: object) -> bool:
        return False


class _CrashMessages:
    def stream(self, **kwargs: Any) -> _CrashStream:
        return _CrashStream()


class _CrashClient:
    def __init__(self) -> None:
        self.messages = _CrashMessages()


@pytest.fixture
async def crash_client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    app.dependency_overrides[get_llm_client] = _CrashClient
    app.dependency_overrides[get_registry] = ToolRegistry
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_chat_stream_maps_unexpected_error_to_sse_event(
    crash_client: httpx.AsyncClient,
) -> None:
    body = ""
    async with crash_client.stream(
        "POST", "/v1/chat/stream", json={"message": "hi"}
    ) as resp:
        assert resp.status_code == 200
        async for chunk in resp.aiter_text():
            body += chunk

    # The client gets a clean error event — never a half-broken stream.
    assert "event: error" in body
    assert "Something went wrong" in body
    # The internal detail is not leaked to the caller.
    assert "sdk blew up" not in body


# ---- tool call surfaced as an SSE `tool` event ----------------------------


def _tool_use(name: str, tool_input: dict[str, Any]) -> Message:
    return Message(
        id="msg_tool",
        type="message",
        role="assistant",
        model="claude-test",
        content=[
            ToolUseBlock(type="tool_use", id="toolu_1", name=name, input=tool_input)
        ],
        stop_reason="tool_use",
        stop_sequence=None,
        usage=Usage(input_tokens=1, output_tokens=1),
    )


class _ToolThenTextMessages:
    """Stream 1: a tool_use (no text deltas). Stream 2: the final text answer."""

    def __init__(self) -> None:
        self._streams = [
            _FakeStream([], _tool_use("get_order", {"order_id": "ord_0001"})),
            _FakeStream(["listo"], _final("listo")),
        ]

    def stream(self, **kwargs: Any) -> _FakeStream:
        return self._streams.pop(0)


class _ToolClient:
    def __init__(self) -> None:
        self.messages = _ToolThenTextMessages()


@pytest.fixture
async def tool_client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    app.dependency_overrides[get_llm_client] = _ToolClient

    def handle(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/v1/orders/ord_0001"
        return httpx.Response(200, json={"id": "ord_0001", "status": "active"})

    bnpl = httpx.AsyncClient(
        transport=httpx.MockTransport(handle), base_url="http://bnpl"
    )
    app.dependency_overrides[get_registry] = lambda: build_registry(bnpl)

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    await bnpl.aclose()


async def test_chat_stream_surfaces_tool_calls(tool_client: httpx.AsyncClient) -> None:
    body = ""
    async with tool_client.stream(
        "POST", "/v1/chat/stream", json={"message": "estado de ord_0001?"}
    ) as resp:
        assert resp.status_code == 200
        async for chunk in resp.aiter_text():
            body += chunk

    # the tool call is visible in the stream: name + args + result preview...
    assert "event: tool" in body
    assert "get_order" in body
    assert "ord_0001" in body
    # ...and the final answer still streams and closes with done
    assert "event: delta" in body
    assert "event: done" in body
