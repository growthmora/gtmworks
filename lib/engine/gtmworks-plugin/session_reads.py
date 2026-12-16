"""A Conversation's own messages, read where its next Turn would be written and never in a sub-agent's session (#3534).

The Engine's read of a session's messages (GET /api/sessions/{id}/messages, v0.23.0 hermes_cli/web_routers/sessions.py
`get_session_messages`) reads the session its resume would land on: `resolve_resume_session_id` (hermes_state_messages.py)
follows the compression chain to its tip, then walks `parent_session_id` forward, the newest child at each step, to the
deepest session holding messages. It passes over a sub-agent's child only by the `_delegate_from` mark on its
`model_config`; a live sub-agent's row was seen without it (docs/engine-probes/conversation-socket.md, section 8), and a
Conversation whose Agent delegated was then read as its sub-agent's session, so gtmworks drew nothing (#3400, #3447).
Worse, a newer sub-agent child with no rows yet makes the walk stop there and answer the parent, so a read across two
pages could join the rows of two sessions (#3534's controls).

This read is the Engine's own, but for that one step: a child whose own row says it was made by a sub-agent
(`source = 'subagent'`, the row's fact that does not depend on the mark) is never a continuation, whatever its marks and
whether or not it holds rows. Everything else is the Engine's: its compression-chain step (`_CHAIN_STEP_SQL`), its child
step built from its own SQL helpers in the same order, its `get_messages` with the compression ancestors, and its
display projection, so a page reads as the Engine's route answers it for a session no sub-agent ran in. What it leans on
is listed in docs/engine-probes/session-read.md, the check at each Engine pin bump.

This module needs no web framework: `tip` and `page` are given the Engine's store and SQL, so they are tested alone."""
from __future__ import annotations

import re

# A stored session's id (lib/engine/sessions.mjs sessionIdLike), and a profile's name as the Engine's routes take it.
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# The largest page the Engine's route answers, and its walk's depth (resolve_resume_session_id).
MOST = 500
DEPTH = 32
# The compression chain's own bound (hermes_state_compression.py `_CHAIN_CAP`) when the Engine's cannot be read.
CHAIN = 1000
NOT_SUBAGENT = "  AND COALESCE(child.source, '') != 'subagent'\n"


def _without_subagents(sql: str) -> str:
    """The Engine's child step with one more condition, put before its single ORDER BY."""
    if sql.count("ORDER BY") != 1:
        raise RuntimeError("the Engine's child step is not the one this read was written for")
    return sql.replace("ORDER BY", NOT_SUBAGENT + "ORDER BY", 1)


def engine_sql():
    """The two steps of the walk, from the Engine's own SQL (hermes_state_compression.py `_CHAIN_STEP_SQL`, and the child
    step of hermes_state_messages.py `resolve_resume_session_id`, built from the same helpers), each passing over a
    sub-agent's child."""
    import hermes_state_compression as compression
    from hermes_state_common import _RESET_END_REASONS_SQL, _legacy_reset_child_sql, _sql_json_extract
    child = ("SELECT id FROM sessions AS child WHERE child.parent_session_id = ? "
             f"  AND {_sql_json_extract('child.model_config', '$._branched_from')} IS NULL "
             f"  AND {_sql_json_extract('child.model_config', '$._delegate_from')} IS NULL "
             f"  AND {_sql_json_extract('child.model_config', '$._reset_from')} IS NULL "
             f"  AND NOT {_legacy_reset_child_sql('child', _RESET_END_REASONS_SQL)} "
             "  AND COALESCE(child.source, '') != 'tool' "
             "ORDER BY child.started_at DESC, child.id DESC LIMIT 1")
    return (_without_subagents(compression._CHAIN_STEP_SQL), _without_subagents(child),
            getattr(compression, "_CHAIN_CAP", CHAIN))


def _first(row):
    if row is None:
        return None
    try:
        return row["id"]
    except (TypeError, IndexError, KeyError):
        return row[0]


def tip(conn, session_id: str, chain_step: str, child_step: str, chain_cap: int = CHAIN) -> str:
    """Where the Engine's resume of `session_id` lands, no sub-agent's child taken: the compression chain's tip, then the
    deepest of its newest children that holds messages; the chain's tip when none does."""
    current = session_id
    seen = {current}
    for _ in range(chain_cap):
        found = _first(conn.execute(chain_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        current = found
    start = current
    best = None
    seen = {current}
    for _ in range(DEPTH):
        if conn.execute("SELECT 1 FROM messages WHERE session_id = ? LIMIT 1", (current,)).fetchone() is not None:
            best = current
        found = _first(conn.execute(child_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        current = found
    return best if best is not None else start


def page(db, session_id: str, *, offset: int, limit: int, include_compacted: bool, sql=None):
    """The session the read lands on and its page, newest first as the Engine's `order=latest` reads (in chronological
    order), with its compression ancestors as the Engine's route reads them. None when the store holds no session of
    exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("the offset is a whole number from 0")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MOST:
        raise ValueError(f"the limit is 1 to {MOST}")
    if db.get_session(session_id) is None:
        return None
    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
    return landed, db.get_messages(landed, limit=limit, offset=offset, latest=True,
                                   include_compacted=include_compacted, include_ancestors=True)
