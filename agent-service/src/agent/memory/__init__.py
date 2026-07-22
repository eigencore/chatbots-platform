"""Durable memory for the agent (semantic facts, episodes) and sessions,
backed by PostgreSQL. Provider- and transport-neutral: nothing here imports
`service` (CLAUDE.md §4). See ADR-0002 for the storage decision.
"""
