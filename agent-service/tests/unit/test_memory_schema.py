"""Contract tests for the agent-memory schema (Level 1 — no DB).

These lock the ADR-0002 shape against accidental drift: table names, the owned
`agent` schema, the generated `tsvector` columns + GIN indexes, and the
role/source guards. They introspect SQLAlchemy metadata only — no network, no
Postgres. Behavioural (real insert/query) tests land with the access layer.
"""

from __future__ import annotations

from sqlalchemy import CheckConstraint, Column, Table

from agent.memory import models  # noqa: F401  (registers tables on Base.metadata)
from agent.memory.base import Base

_TABLES = Base.metadata.tables


def _table(name: str) -> Table:
    return _TABLES[f"agent.{name}"]


def _assert_generated_gin(table_name: str, col_name: str, index_name: str) -> None:
    table = _table(table_name)
    col = table.c[col_name]
    assert isinstance(col, Column)
    assert col.computed is not None
    assert col.computed.persisted is True

    index = next(ix for ix in table.indexes if ix.name == index_name)
    assert index.dialect_options["postgresql"]["using"] == "gin"


def test_expected_tables_registered_under_agent_schema() -> None:
    assert set(_TABLES) == {
        "agent.chat_sessions",
        "agent.chat_messages",
        "agent.facts",
        "agent.episodes",
    }
    for table in _TABLES.values():
        assert table.schema == "agent"


def test_facts_tsvector_is_generated_stored_with_gin_index() -> None:
    _assert_generated_gin("facts", "content_tsv", "ix_facts_content_tsv")


def test_episodes_tsvector_is_generated_stored_with_gin_index() -> None:
    _assert_generated_gin("episodes", "summary_tsv", "ix_episodes_summary_tsv")


def test_chat_message_guards_role_and_cascades_from_session() -> None:
    table = _table("chat_messages")
    checks = [c for c in table.constraints if isinstance(c, CheckConstraint)]
    assert any("role" in str(c.sqltext) for c in checks)

    fk = next(iter(table.foreign_keys))
    assert fk.column.table.name == "chat_sessions"
    assert fk.ondelete == "CASCADE"


def test_fact_guards_source() -> None:
    table = _table("facts")
    checks = [c for c in table.constraints if isinstance(c, CheckConstraint)]
    assert any("source" in str(c.sqltext) for c in checks)
