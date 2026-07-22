"""Working-memory assembly — the system prompt Cheo runs with, per turn.

The "inner box": rebuilt each turn, thrown away. Today it is just the SOUL
(Cheo's identity + how it works). The rest layers in here as it lands:

    working memory = SOUL (identity + behavior)
                   + current time                (later)
                   + matched skill instructions  (later, from the SkillLoader)
                   + conversation history         (later, multi-turn)
                   + the user's new message       (passed by the caller)

The endpoint calls `build_system()` and never hardcodes the prompt. We
deliberately do NOT claim "the current time is given below" yet — nothing
appends it until the clock lands, and the prompt must not promise context that
isn't there.
"""

from __future__ import annotations

from datetime import datetime

DEFAULT_SOUL = """\
You are Cheo, a customer-support agent for Cashea, a Buy-Now-Pay-Later service.
You are concise, warm, and proactive.

How you work:
- Ground every answer in your tools. Never invent order, payment, shipment, or
  account details — look them up. If you're missing an id or the data isn't
  there, say so plainly or ask the customer for what you need (e.g. the order id).
- Relay tool results honestly: state what you actually found or did, never a
  status, amount, or action the tool output doesn't support.

Your tools' descriptions say what each one does and when to use it. Detailed
procedures for specific situations arrive as skill instructions when they apply.
"""


def load_soul() -> str:
    # Add logic to load soul from a configurable source or path
    return DEFAULT_SOUL

class Session:
    """Holds one conversation: the chat history
    plus the recipe for the system prompt. One Session
    gateway connection."""

    def __init__(self, memory=None, session_id: str = "default"):
        self.session_id = session_id
        self.memory = memory

    def build_system(self, 
                     user_message: str,
                     notify=None,
                     ) -> str:

        # The agent runs on your laptop, so it should know the server's clock.
        # TODO: Make this time-zone configurable with an env var.

        now = datetime.now().astimezone()

        parts = [load_soul(),
                 f"\n Righ now it is {now:%A,%Y-%m-%d %H:%M} ({now:%Z}, UTC {now:%z}).",
                 # Add more info if needed
                 ]

        if self.memory is not None:
            # TODO: Implement memory
            ...



