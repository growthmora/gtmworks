"""Which sessions are an Owner's (#884), kept in the plugin's own data of the main Agent's profile
(plugins/plugin_storage.py: <profile>/plugin-data/gtmworks/data.db), never in the plugin's folder, which a release
replaces. The plugin's route writes a mark (dashboard/plugin_api.py) and the tools read it, both inside the Engine.
When a person stops being an Owner, gtmworks takes every mark of theirs off through the same route (#886).

A mark has a short life: gtmworks marks a session again before each Run it starts, so a mark that was never taken off
(a missed removal) ends by itself.

A mark names the tools it lets the session use (#1133): an Owner's Conversation with any Agent may start an App's
sign-in, and only the Owner's Conversation with the main Agent may make an Agent (#885). A mark written by an earlier
release names none, and lets both."""
from __future__ import annotations

import time

NAME = "gtmworks"
# The tools a mark can name: `make` the main Agent's tool that makes an Agent, `connections` Hermes's own sign-in tool.
TOOLS = ("make", "connections")
# How long a mark lasts when gtmworks names no life, and the longest it may name.
DEFAULT_SECONDS = 900
LONGEST_SECONDS = 3600


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS owner_sessions (session_id TEXT PRIMARY KEY, person TEXT NOT NULL, "
               "marked REAL NOT NULL, until REAL NOT NULL, tools TEXT NOT NULL DEFAULT '')")
    if "tools" not in {row[1] for row in db.execute("PRAGMA table_info(owner_sessions)")}:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN tools TEXT NOT NULL DEFAULT ''")
    return db


def life(seconds) -> float:
    """The life gtmworks asked for, within 1 second and LONGEST_SECONDS; none is DEFAULT_SECONDS."""
    if seconds is None:
        return float(DEFAULT_SECONDS)
    return float(min(max(int(seconds), 1), LONGEST_SECONDS))


def _named(tools) -> str:
    """The tools a mark names, in the one order this module keeps; a list with nothing it knows names none (both)."""
    wanted = [tool for tool in TOOLS if isinstance(tools, (list, tuple)) and tool in tools]
    return ",".join(wanted)


def mark(session_id: str, person: str, seconds=None, tools=None) -> float:
    now = time.time()
    until = now + life(seconds)
    db = _db()
    try:
        with db:
            db.execute("INSERT OR REPLACE INTO owner_sessions VALUES (?, ?, ?, ?, ?)",
                       (session_id, person, now, until, _named(tools)))
    finally:
        db.close()
    return until


def read(session_id: str) -> dict | None:
    """The live mark of a session, or None: an unknown session and a mark past its life alike."""
    if not session_id:
        return None
    db = _db()
    try:
        row = db.execute("SELECT person, until, tools FROM owner_sessions WHERE session_id = ?", (session_id,)).fetchone()
    finally:
        db.close()
    if not row or row[1] <= time.time():
        return None
    return {"person": row[0], "until": row[1], "tools": [tool for tool in (row[2] or "").split(",") if tool]}


def allows(mark_: dict | None, tool: str) -> bool:
    """Whether a mark lets this tool: a mark that names none (an earlier release's) lets every one."""
    return bool(mark_) and (not mark_.get("tools") or tool in mark_["tools"])


def forget(person: str) -> int:
    """Every mark of a person taken off, so their sessions' next call of a tool is refused; answers how many."""
    db = _db()
    try:
        with db:
            return db.execute("DELETE FROM owner_sessions WHERE person = ?", (person,)).rowcount
    finally:
        db.close()


def listed() -> list[dict]:
    """Every live mark; one past its life is dropped here."""
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM owner_sessions WHERE until <= ?", (now,))
        return [{"session_id": r[0], "person": r[1], "until": r[2],
                 "tools": [tool for tool in (r[3] or "").split(",") if tool]}
                for r in db.execute("SELECT session_id, person, until, tools FROM owner_sessions ORDER BY marked")]
    finally:
        db.close()
