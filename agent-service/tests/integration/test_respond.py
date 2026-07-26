"""Integration tests for ``respond()`` — the turn orchestrator against a real DB.

Ported from Waku's ``test_turn_meta``: the assistant row carries a ``meta`` JSON so
a reopened thread renders the full turn card (gate decision, iterations, latency,
tools, model/provider) — not just the text. The LLM is scripted (offline,
deterministic); Postgres is real (the thing under test). See ``helpers.py`` /
``README.md``.
"""

from __future__ import annotations

import uuid
from typing import Any

from agent.memory.db import Database
from agent.memory.repositories import SessionRepository
from agent.tools.registry import Tool, ToolRegistry
from integration.helpers import (
    ScriptedClient,
    make_agent,
    response,
    text_block,
    tool_block,
)

_ORDER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"order_id": {"type": "string"}},
    "required": ["order_id"],
}


async def _new_session(database: Database) -> uuid.UUID:
    """A committed chat_sessions row — chat_messages FKs to it, so respond()'s
    persistence needs it to exist first (the transport owns this in production)."""
    async with database.session() as session:
        row = await SessionRepository(session).create_session()
    return row.id


async def _assistant_meta(
    database: Database, session_id: uuid.UUID
) -> dict[str, Any] | None:
    async with database.session() as session:
        messages = await SessionRepository(session).list_messages(session_id)
    assistant = [m for m in messages if m.role == "assistant"][-1]
    return assistant.meta


async def test_turn_meta_is_saved_with_gate_iterations_and_tools(
    database: Database,
) -> None:
    async def lookup_order(order_id: str) -> str:
        return f"order {order_id}: delivered"

    tools = ToolRegistry()
    tools.register(
        Tool(
            name="lookup_order",
            description="look up an order by id",
            input_schema=_ORDER_SCHEMA,
            fn=lookup_order,
        )
    )
    # script = [gate, then the loop's turn]: a tool call, then the final answer.
    client = ScriptedClient(
        [
            response(
                [
                    text_block(
                        '{"retrieve": true, "query": "order 7", '
                        '"reason": "asks about order"}'
                    )
                ]
            ),
            response([tool_block("lookup_order", {"order_id": "7"})], "tool_use"),
            response([text_block("Tu orden 7 fue entregada.")]),
        ]
    )
    agent = make_agent(database, client, tools=tools)
    session_id = await _new_session(database)

    await agent.respond(session_id, "¿dónde está mi orden 7?")

    meta = await _assistant_meta(database, session_id)
    assert meta is not None
    assert meta["gate"]["decision"] == "retrieve"
    assert meta["iterations"] == 2  # the tool turn + the final answer
    assert isinstance(meta["latency_ms"], int)
    assert [t["tool"] for t in meta["tools"]] == ["lookup_order"]
    assert meta["model"] == "fake-chat-model"
    assert meta["provider"] == "anthropic"


async def test_no_tool_turn_still_saves_meta(database: Database) -> None:
    client = ScriptedClient(
        [
            response(
                [text_block('{"retrieve": false, "query": "", "reason": "greeting"}')]
            ),
            response([text_block("¡Hola! ¿En qué te ayudo?")]),
        ]
    )
    agent = make_agent(database, client)
    session_id = await _new_session(database)

    result = await agent.respond(session_id, "hola")

    assert "Hola" in result.reply
    meta = await _assistant_meta(database, session_id)
    assert meta is not None
    assert meta["gate"]["decision"] == "skip"
    assert meta["tools"] == []
