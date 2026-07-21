"""Contract tests for POST /v1/chat (Level 1 — deterministic, no network).

The LLM client dependency is overridden with a fake, so the real agent loop
runs against a canned response — exercising the full service -> agent path
without an API key or a network call.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import anthropic
import httpx
import pytest
from anthropic.types import Message, TextBlock, Usage

from agent.tools.registry import ToolRegistry
from service.core.llm import get_llm_client
from service.core.tooling import get_registry
from service.main import create_app


class _FakeMessages:
    async def create(self, **kwargs: Any) -> Message:
        return Message(
            id="msg_fake",
            type="message",
            role="assistant",
            model="claude-test",
            content=[TextBlock(type="text", text="hi from fake", citations=None)],
            stop_reason="end_turn",
            stop_sequence=None,
            usage=Usage(input_tokens=1, output_tokens=1),
        )


class _FakeClient:
    def __init__(self) -> None:
        self.messages = _FakeMessages()


@pytest.fixture
async def chat_client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    app.dependency_overrides[get_llm_client] = _FakeClient
    app.dependency_overrides[get_registry] = ToolRegistry
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_chat_returns_a_reply(chat_client: httpx.AsyncClient) -> None:
    resp = await chat_client.post("/v1/chat", json={"message": "hello"})

    assert resp.status_code == 200
    assert resp.json() == {"reply": "hi from fake", "iterations": 1}


async def test_chat_rejects_empty_message(chat_client: httpx.AsyncClient) -> None:
    # Validation at the boundary: Field(min_length=1) → 422, loop never runs.
    resp = await chat_client.post("/v1/chat", json={"message": ""})

    assert resp.status_code == 422


class _BoomMessages:
    async def create(self, **kwargs: Any) -> Message:
        raise anthropic.APIError(
            "upstream boom", httpx.Request("POST", "http://test"), body=None
        )


class _BoomClient:
    def __init__(self) -> None:
        self.messages = _BoomMessages()


@pytest.fixture
async def boom_client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app()
    app.dependency_overrides[get_llm_client] = _BoomClient
    app.dependency_overrides[get_registry] = ToolRegistry
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_chat_maps_provider_error_to_clean_502(
    boom_client: httpx.AsyncClient,
) -> None:
    resp = await boom_client.post("/v1/chat", json={"message": "hello"})

    assert resp.status_code == 502
    assert resp.json() == {"detail": "The assistant is temporarily unavailable."}
    # the upstream detail is logged server-side, never leaked to the caller
    assert "boom" not in resp.text
