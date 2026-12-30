"""The removal the main Agent was asked for and has not carried out yet (#1136, spec #1124), one per session, and the
turn each of the main Agent's sessions is in, kept in the plugin's own data of the main Agent's profile
(plugins/plugin_storage.py), never in the plugin's folder.

Removing an Agent cannot be undone, so it takes two turns. A turn is what the Engine starts for one message: its
``pre_llm_call`` hook fires once at its start with a ``turn_id`` of its own (agent/turn_context.py
``_bind_turn_identity``), and the plugin keeps that id with the session's mark as it stood then (marks.py). gtmworks marks
the session before each Run it starts for the Administrator's message, so a turn that began under a newer mark is one a
new message from them started. A tool's handler is told no turn of its own (a Run's ``task_id`` is its session), so it
reads the turn kept here.

The first call of the removal tool removes nothing: it keeps the Agent it named, the person whose session it was, and
the turn it was asked in. A later call removes only in another turn that began under a newer mark, for the same person
and the same Agent. A call in the same turn, which a page or a file the main Agent read can ask for, removes nothing,
even when the Administrator wrote again while that turn was running: the turn's own mark is the one it began under. A
message sent before the removal was asked answers nothing either, though its turn comes after. In a Team chat the mark is the
message's own (writers.py), so another person's "yes" begins no such turn. A call naming another Agent replaces what is kept here and removes nothing either. A session whose turn was never kept (the
hook did not run) never removes.

The Engine's own approval request would replace this once gtmworks draws it in a Conversation (#1139,
docs/engine-probes/plugin-approval.md).
"""
from __future__ import annotations

import time

# How long an asked removal waits for the Administrator's answer, and a kept turn for its next one: the longest life of
# a mark (marks.LONGEST_SECONDS).
LIFE = 3600


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS asked_removals (session_id TEXT PRIMARY KEY, person TEXT NOT NULL, "
               "agent_profile TEXT NOT NULL, turn_id TEXT NOT NULL, marked REAL NOT NULL, asked REAL NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS session_turns (session_id TEXT PRIMARY KEY, turn_id TEXT NOT NULL, "
               "marked REAL NOT NULL, began REAL NOT NULL, writer TEXT NOT NULL DEFAULT '')")
    # A store made before Team chats had writers (#4607) has no column for one.
    if "writer" not in {row[1] for row in db.execute("PRAGMA table_info(session_turns)")}:
        db.execute("ALTER TABLE session_turns ADD COLUMN writer TEXT NOT NULL DEFAULT ''")
    return db


def began(session_id: str, turn_id: str, marked: float, writer: str = "") -> None:
    """A turn began, under the mark of this time; ``writer`` is the author of the message it answers, in a Team chat."""
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM session_turns WHERE began <= ?", (now - LIFE,))
            db.execute("INSERT OR REPLACE INTO session_turns (session_id, turn_id, marked, began, writer) "
                       "VALUES (?, ?, ?, ?, ?)", (str(session_id), str(turn_id), float(marked), now, str(writer)))
    finally:
        db.close()


def turn(session_id: str) -> dict | None:
    """The turn the session is in, or None when none was kept."""
    db = _db()
    try:
        row = db.execute("SELECT turn_id, marked, began, writer FROM session_turns WHERE session_id = ?",
                         (str(session_id),)).fetchone()
    finally:
        db.close()
    if not row or row[2] <= time.time() - LIFE:
        return None
    return {"turn_id": row[0], "marked": row[1], "writer": row[3]}


def ask(session_id: str, person: str, agent_profile: str, current: dict | None) -> None:
    """The removal of this Agent asked in this turn of the session; any earlier ask of the session is replaced."""
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM asked_removals WHERE asked <= ?", (now - LIFE,))
            db.execute("INSERT OR REPLACE INTO asked_removals VALUES (?, ?, ?, ?, ?, ?)",
                       (str(session_id), str(person), str(agent_profile), str((current or {}).get("turn_id") or ""),
                        float((current or {}).get("marked") or 0), now))
    finally:
        db.close()


def asked(session_id: str) -> dict | None:
    """The removal this session asked for and has not carried out, or None: one past its life alike."""
    db = _db()
    try:
        row = db.execute("SELECT person, agent_profile, turn_id, marked, asked FROM asked_removals WHERE session_id = ?",
                         (str(session_id),)).fetchone()
    finally:
        db.close()
    if not row or row[4] <= time.time() - LIFE:
        return None
    return {"person": row[0], "agent_profile": row[1], "turn_id": row[2], "marked": row[3], "asked": row[4]}


def same(found: dict | None, person: str, agent_profile: str) -> bool:
    """Whether a removal was asked in this session by this person, for this Agent."""
    return bool(found) and found["person"] == person and found["agent_profile"] == agent_profile


def answered(found: dict | None, person: str, agent_profile: str, current: dict | None) -> bool:
    """Whether a call now carries out the removal asked: the same person and Agent, in another turn that a message the
    Administrator sent since began."""
    return (same(found, person, agent_profile) and bool(current) and bool(current["turn_id"])
            and current["turn_id"] != found["turn_id"] and current["marked"] > max(found["marked"], found["asked"]))


def heard(session_id: str, person: str, what: str) -> str:
    """Whether the Administrator said yes to `what`, asking for it when it was not asked yet: ``yes``; ``waiting``, asked in this
    very turn; or ``asked``, just now. `what` is an Agent's profile, or whatever else waits for a yes in a later turn: a webhook's
    deletion, or what is written into a Vercel project (webhook_tool.py, vercel_env.py)."""
    found, current = asked(session_id), turn(session_id)
    if answered(found, person, what, current):
        return "yes"
    # Asked again in the turn it was asked in: what was asked stays under its own turn. Anything else is a first call.
    if same(found, person, what) and current and current["turn_id"] == found["turn_id"]:
        return "waiting"
    ask(session_id, person, what, current)
    return "asked"


def done(session_id: str) -> None:
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM asked_removals WHERE session_id = ?", (str(session_id),))
    finally:
        db.close()
