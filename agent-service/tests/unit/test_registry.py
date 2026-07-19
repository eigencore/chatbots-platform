"""Unit tests for the tool registry (Level 1 — deterministic, no LLM)."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from agent.tools.registry import Tool, ToolRegistry

_SCHEMA: dict[str, Any] = {"type": "object", "properties": {}}


def _tool(name: str, fn: Callable[..., Awaitable[str]]) -> Tool:
    return Tool(name=name, description="test tool", input_schema=_SCHEMA, fn=fn)


async def test_execute_runs_the_tool_and_returns_its_string() -> None:
    async def echo(text: str) -> str:
        return f"echo:{text}"

    reg = ToolRegistry()
    reg.register(_tool("echo", echo))

    assert await reg.execute("echo", {"text": "hi"}) == "echo:hi"


async def test_unknown_tool_returns_error_instead_of_raising() -> None:
    reg = ToolRegistry()

    assert await reg.execute("nope", {}) == "Error: unknown tool 'nope'"


async def test_tool_that_raises_is_surfaced_as_text() -> None:
    async def boom() -> str:
        raise RuntimeError("kaboom")

    reg = ToolRegistry()
    reg.register(_tool("boom", boom))

    out = await reg.execute("boom", {})

    assert out.startswith("Error running boom:")
    assert "kaboom" in out


def test_schemas_expose_the_api_shape() -> None:
    async def t() -> str:
        return "x"

    reg = ToolRegistry()
    reg.register(_tool("t", t))

    assert reg.schemas() == [
        {"name": "t", "description": "test tool", "input_schema": _SCHEMA}
    ]
