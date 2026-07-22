"""SQLAlchemy models for agent memory & sessions (ADR-0002).

Four tables under the owned ``agent`` schema:

- ``chat_sessions`` / ``chat_messages`` — conversation persistence. The raw
  message log is what consolidation reads from.
- ``facts``    — semantic memory (durable facts), full-text searchable.
- ``episodes`` — episodic memory (dated, distilled), full-text searchable.

Full-text search uses a generated ``tsvector`` column (``spanish`` dictionary)
with a GIN index — the database maintains it automatically, so there are no
triggers to write or keep in sync.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    String,
    Text,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column, relationship

from agent.memory.base import Base


class ChatSession(Base):
    """One conversation. Sessions are a first-class entity so the product can
    offer "new chat" / switch between past conversations."""

    __tablename__ = "chat_sessions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    title: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    messages: Mapped[list[ChatMessage]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ChatMessage(Base):
    """Raw conversation log. Consolidation reads unconsolidated rows from here
    to distil durable ``facts`` / ``episodes``."""

    __tablename__ = "chat_messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="role_valid"),
        Index("ix_chat_messages_session_seq", "session_id", "seq"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Insertion order, guaranteed. `created_at` cannot order a conversation:
    # now() is the *transaction* timestamp, so messages written in one
    # transaction share it and the tiebreak would fall to a random UUID. A
    # sequence gives a total, monotonic order independent of the clock.
    seq: Mapped[int] = mapped_column(BigInteger, Identity(), nullable=False)
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("chat_sessions.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # Per-turn telemetry (gate decision, latency, tools, iterations) — ADR-0002.
    meta: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    consolidated: Mapped[bool] = mapped_column(
        server_default="false", default=False, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    session: Mapped[ChatSession] = relationship(back_populates="messages")


class Fact(Base):
    """Semantic memory: a durable fact about the user, their people, or their
    projects. Retrieved by full-text search over ``content_tsv``."""

    __tablename__ = "facts"
    __table_args__ = (
        CheckConstraint("source IN ('user', 'consolidation')", name="source_valid"),
        Index("ix_facts_content_tsv", "content_tsv", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    subject: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str] = mapped_column(
        String(32), server_default="user", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Generated + STORED: the DB recomputes it whenever subject/content change.
    content_tsv: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('spanish', subject || ' ' || content)", persisted=True),
    )


class Episode(Base):
    """Episodic memory: a dated, distilled summary of something that happened.
    Retrieved by full-text search over ``summary_tsv``."""

    __tablename__ = "episodes"
    __table_args__ = (
        Index("ix_episodes_summary_tsv", "summary_tsv", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    happened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    summary_tsv: Mapped[str] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('spanish', summary)", persisted=True),
    )
