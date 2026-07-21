"""Chat endpoint — the first place the agent loop actually runs.

Single-turn and stateless for now: one user message in, one reply out. No
session/history and no skills yet — those are separate pillars (`agent/runtime`,
`agent/skills`) that will assemble a richer `system` + `messages` later. This
endpoint just proves the `service -> agent` path end to end.
"""

from __future__ import annotations

from anthropic import AsyncAnthropic
from anthropic.types import MessageParam
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from agent.loop.agent import run_loop
from agent.tools.registry import ToolRegistry
from service.core.config import Settings, get_settings
from service.core.llm import get_llm_client
from service.core.tooling import get_registry

router = APIRouter(tags=["chat"])

# Placeholder persona. TODO: move to agent/runtime/session once that pillar
# lands — that is where the system prompt, history, and skills get assembled.
DEFAULT_SYSTEM = "You are a helpful assistant. Answer concisely and honestly."


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)


class ChatResponse(BaseModel):
    reply: str
    iterations: int


@router.post("/chat", response_model=ChatResponse)
async def chat(
    req: ChatRequest,
    client: AsyncAnthropic = Depends(get_llm_client),
    settings: Settings = Depends(get_settings),
    tools: ToolRegistry = Depends(get_registry),
) -> ChatResponse:
    messages: list[MessageParam] = [{"role": "user", "content": req.message}]
    result = await run_loop(
        client=client,
        model=settings.anthropic_chat_model,
        system=DEFAULT_SYSTEM,
        messages=messages,
        tools=tools,
    )
    return ChatResponse(reply=result.reply, iterations=result.iterations)
