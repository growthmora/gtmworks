"""What Settings › Usage reads of a profile's own store beside the Engine's usage analytics: its latest failed turn, for the
no-failed-run streak (#4041), and its period's sessions, for the tokens of each kind of work, the hours and the prices.

The Engine's usage analytics answer carries no outcome of a run, so the streak reads the Engine's own failed-turn
boundaries (`display_kind = 'failed_turn'` in the profile's state.db; agent/conversation_loop.py
`_close_durable_failed_turn` and gateway/run_turn_persistence.py `_hmwa_close_failed_turn`). A boundary gtmworks marked
`interrupted` is a turn its person stopped (stops.py), never a failed run. The latest one is null when the store holds
no failed turn. The store is the profile's own, opened read-only by the plugin route."""
from __future__ import annotations

import json
import re
import sqlite3
import time
from pathlib import Path

PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

# A failed turn's boundary carries its error in display_metadata; a person's stopped turn carries `interrupted: true`.
_FAILED = """SELECT COALESCE(m.timestamp, s.started_at) AS at, m.display_metadata AS meta
FROM messages m JOIN sessions s ON s.id = m.session_id
WHERE m.role = 'assistant' AND m.display_kind = 'failed_turn'
  AND COALESCE(m.timestamp, s.started_at) IS NOT NULL
  AND COALESCE(m.timestamp, s.started_at) <= ?"""


def _stopped(meta) -> bool:
    if isinstance(meta, str):
        try:
            meta = json.loads(meta)
        except ValueError:
            return False
    return isinstance(meta, dict) and meta.get("interrupted") is True


def read(db, *, now=None) -> dict:
    """The profile's latest failed turn at or before *now* (epoch seconds), or null; `now` is injectable for tests."""
    now = time.time() if now is None else float(now)
    with db._read_ctx() as conn:
        try:
            rows = conn.execute(_FAILED, (now,)).fetchall()
        except sqlite3.OperationalError:
            rows = []
    latest = None
    for row in rows:
        at = row[0] if not hasattr(row, "keys") else row["at"]
        meta = row[1] if not hasattr(row, "keys") else row["meta"]
        if not isinstance(at, (int, float)) or isinstance(at, bool) or _stopped(meta):
            continue
        if latest is None or at > latest:
            latest = at
    return {"lastFailedAt": latest}


# The columns of a listed session Usage counts by (lib/engine/sessions.mjs periodSessions), and how many sessions of one period
# an answer holds: four Routines an hour for ninety days are 8,640, about 2 MB.
SESSION_FIELDS = ("source", "created_source", "title", "model", "input_tokens", "output_tokens", "cache_read_tokens",
                  "cache_write_tokens", "cost_status", "started_at")
MOST_SESSIONS = 10000


def sessions(db, days: int, *, now=None) -> dict:
    """The sessions of the profile's human-facing list that started in the last *days*, SESSION_FIELDS of each, by the
    Engine's own listing (web_routers/sessions.py get_sessions, archived ones included), asked once, newest start first: what
    the profile did before the period never fills the answer. `whole` is false when the period itself holds more than one
    answer does. Over HTTP the list is 100 rows a page, about 160 KB each with every column
    and preview, and each page sorts the whole store again: a profile of 900 sessions took 300 ms of the dashboard's one
    process, this read 55."""
    from hermes_cli.web_routers.sessions import subagent_listing_scope
    since = (time.time() if now is None else float(now)) - days * 86400
    include, exclude = subagent_listing_scope(Path(db.db_path).parent, source=None, sources=None, exclude_sources=None)
    listed = db.list_sessions_rich(limit=MOST_SESSIONS + 1, offset=0, order_by_last_active=False, compact_rows=True,
                                   exclude_sources=exclude or None, min_message_count=0, include_archived=True,
                                   archived_only=False, include_subagents=include)
    started = [row for row in listed if isinstance(row.get("started_at"), (int, float)) and row["started_at"] >= since]
    return {"sessions": [{name: row.get(name) for name in SESSION_FIELDS} for row in started], "whole": len(started) <= MOST_SESSIONS}
