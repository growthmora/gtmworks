"""A profile's latest failed turn, for Settings › Usage's no-failed-run streak (#4041).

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
