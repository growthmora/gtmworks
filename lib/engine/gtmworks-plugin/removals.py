"""The removal the main Agent was asked for and has not carried out yet (#1136, spec #1124), one per session, kept in the
plugin's own data of the main Agent's profile (plugins/plugin_storage.py), never in the plugin's folder.

Removing an Agent cannot be undone, so it takes two turns. The first call of the removal tool removes nothing: it keeps
here the Agent it named, the person whose session it was, and when gtmworks last marked the session (marks.py). A later
call removes only when the session was marked again since: gtmworks marks it before each Run it starts for the
Administrator's message and at no other time, so a newer mark is a new message from them. A call in the same Run, which
a page or a file the main Agent read can ask for, finds the same mark and removes nothing. A call naming another Agent
replaces what is kept here and removes nothing either.

The Engine's own approval request would replace this once gtmworks draws it in a Conversation (#1139,
docs/engine-probes/plugin-approval.md).
"""
from __future__ import annotations

import time

NAME = "gtmworks"
# How long an asked removal waits for the Administrator's answer: the longest life of a mark (marks.LONGEST_SECONDS).
LIFE = 3600


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS asked_removals (session_id TEXT PRIMARY KEY, person TEXT NOT NULL, "
               "agent_profile TEXT NOT NULL, marked REAL NOT NULL, asked REAL NOT NULL)")
    return db


def ask(session_id: str, person: str, agent_profile: str, marked: float) -> None:
    """The removal of this Agent asked in this session, under the session's mark of this time; any earlier ask of the
    session is replaced."""
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM asked_removals WHERE asked <= ?", (now - LIFE,))
            db.execute("INSERT OR REPLACE INTO asked_removals VALUES (?, ?, ?, ?, ?)",
                       (str(session_id), str(person), str(agent_profile), float(marked), now))
    finally:
        db.close()


def asked(session_id: str) -> dict | None:
    """The removal this session asked for and has not carried out, or None: one past its life alike."""
    db = _db()
    try:
        row = db.execute("SELECT person, agent_profile, marked, asked FROM asked_removals WHERE session_id = ?",
                         (str(session_id),)).fetchone()
    finally:
        db.close()
    if not row or row[3] <= time.time() - LIFE:
        return None
    return {"person": row[0], "agent_profile": row[1], "marked": row[2], "asked": row[3]}


def answered(found: dict | None, person: str, agent_profile: str, marked) -> bool:
    """Whether a call now carries out the removal asked: the same person, the same Agent, and a mark newer than the one
    the removal was asked under, that is a message the Administrator sent since."""
    return (bool(found) and found["person"] == person and found["agent_profile"] == agent_profile
            and isinstance(marked, (int, float)) and marked > found["marked"])


def done(session_id: str) -> None:
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM asked_removals WHERE session_id = ?", (str(session_id),))
    finally:
        db.close()
