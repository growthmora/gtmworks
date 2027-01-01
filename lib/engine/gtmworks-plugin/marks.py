"""Which sessions are an Owner's (#884), kept in the plugin's own data of the main Agent's profile
(plugins/plugin_storage.py: <profile>/plugin-data/gtmworks/data.db), never in the plugin's folder, which a release
replaces. The plugin's route writes a mark (dashboard/plugin_api.py) and the tools read it, both inside the Engine.
When a person stops being an Owner, gtmworks takes every mark of theirs off through the same route (#886).

A mark has a short life: gtmworks marks a session again before each Run it starts, so a mark that was never taken off
(a missed removal) ends by itself.

A mark names the tools it lets the session use (#1133): the Owner's Conversation with the main Agent may use the team tools:
make an Agent, change an Agent's setting or remove an Agent (#885, #1134, #1136). A mark written by an earlier release names
no tool, and lets every one. It also
carries the Company's offered models and Members for the tools to answer from (#1134, #3371), never kept past the mark's
life.

The models are read of every provider the Company signed in to, which can take the Engine seconds, and one tool alone
chooses from them. So a mark is written `pending` before the message goes, and gtmworks gives it the list after
(`settle`, #4510): only to the very mark that waits for it, by the time it was written, so a list that comes late never
brings back a mark taken off since, nor one written since for another person's message. The tool waits for it (`settled`).

When a mark was written tells the removal tool which turn a new message from the Administrator started (#1136): gtmworks
marks the session before each Run it starts for their message, and the plugin keeps the mark each turn began under
(removals.py)."""
from __future__ import annotations

import json
import time

# The tools a mark can name: `make` the main Agent's team tools (making an Agent, changing an Agent's setting, putting a
# recurring task on an Agent, managing a webhook and removing an Agent, #885, #1134, #1352, #5330, #1136). `connections` was Hermes's own sign-in tool (#1133), which no mark
# rules any more (#4561, app_box.py): an earlier gtmworks still names it, and a mark that named only an unknown tool would be
# read as naming none, which lets every one. `pause` is the main Agent's tool that pauses the Agents and lifts it (#5938): an
# Administrator's mark names it beside `make`, and a Manager's beside `connections`, for that same reason.
TOOLS = ("make", "connections", "pause")
# The Company's default thinking levels a mark may carry so the make tool writes it into a new Agent's profile (#3986).
EFFORTS = ("low", "medium", "high")
# How long a mark lasts when gtmworks names no life, and the longest it may name.
DEFAULT_SECONDS = 900
LONGEST_SECONDS = 3600
# How long the settings tool waits for the models a mark still waits for, and how often it looks.
PENDING_SECONDS = 30.0
PENDING_LOOK = 0.25


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS owner_sessions (session_id TEXT PRIMARY KEY, person TEXT NOT NULL, "
               "marked REAL NOT NULL, until REAL NOT NULL, tools TEXT NOT NULL DEFAULT '', access TEXT, "
               "unread INTEGER NOT NULL DEFAULT 0, members TEXT, effort TEXT, pending INTEGER NOT NULL DEFAULT 0, events TEXT)")
    # A mark set before #1133 or #1134 has no tool list, access list or unread flag; a release adds them to the
    # profile's own store in place.
    columns = {row[1] for row in db.execute("PRAGMA table_info(owner_sessions)")}
    if "tools" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN tools TEXT NOT NULL DEFAULT ''")
    if "access" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN access TEXT")
    if "unread" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN unread INTEGER NOT NULL DEFAULT 0")
    # The Company's Members and the Agents each may talk to (#3371), as gtmworks read them for this turn's mark.
    if "members" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN members TEXT")
    if "effort" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN effort TEXT")
    if "pending" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN pending INTEGER NOT NULL DEFAULT 0")
    # The public address of the main Agent's webhooks (#5330), which only gtmworks knows.
    if "events" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN events TEXT")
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


def _access(access):
    """The Provider and model list gtmworks offered for this Company, short and plain; None means it did not say."""
    if access is None:
        return None
    rows = []
    for entry in list(access)[:64]:
        if not isinstance(entry, dict):
            continue
        provider = str(entry.get("provider") or "")[:64]
        if not provider:
            continue
        models = entry.get("models")
        if models is not None:
            models = [str(model)[:200] for model in list(models)[:500] if isinstance(model, str)]
        rows.append({"provider": provider, "models": models})
    return rows


def _members(members):
    """The Company's Members gtmworks sent with the mark (#3371): each one's name, Role and the Agents they may talk to,
    short and plain; None means it did not say. shortcut: a Company past 1,000 Members, or past 200 Agents for one, is
    read up to there; upgrade when a Company that size talks to the main Agent."""
    if members is None:
        return None
    rows = []
    for entry in list(members)[:1000]:
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("name") or "")[:100]
        role = str(entry.get("role") or "")[:40]
        agents = [str(agent)[:100] for agent in list(entry.get("agents") or [])[:200] if isinstance(agent, str)]
        if name and role:
            rows.append({"name": name, "role": role, "agents": agents})
    return rows


def mark(session_id: str, person: str, seconds=None, tools=None, access=None, unread=False, members=None, effort=None,
         pending=False, events=None) -> tuple[float, float]:
    """The session's mark written; answers when it ends and when it was written, which `settle` names it by."""
    now = time.time()
    until = now + life(seconds)
    offered = _access(access)
    team = _members(members)
    # The Company's default level for a new Agent (#3986); none when the mark names no level it knows.
    level = effort if isinstance(effort, str) and effort in EFFORTS else None
    db = _db()
    try:
        with db:
            db.execute("INSERT OR REPLACE INTO owner_sessions (session_id, person, marked, until, tools, access, unread, "
                       "members, effort, pending, events) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (session_id, person, now, until, _named(tools),
                        None if offered is None else json.dumps(offered, separators=(",", ":")), 1 if unread else 0,
                        None if team is None else json.dumps(team, separators=(",", ":"), ensure_ascii=False), level,
                        1 if pending else 0, events if isinstance(events, str) else None))
    finally:
        db.close()
    return until, now


def settle(session_id: str, marked: float, access=None, unread=False) -> bool:
    """The models given to the mark that waits for them, written at `marked`; False when it is no longer that mark."""
    offered = _access(access)
    db = _db()
    try:
        with db:
            return db.execute("UPDATE owner_sessions SET access = ?, unread = ?, pending = 0 "
                              "WHERE session_id = ? AND marked = ? AND pending = 1",
                              (None if offered is None else json.dumps(offered, separators=(",", ":")),
                               1 if unread or offered is None else 0, session_id, float(marked))).rowcount == 1
    finally:
        db.close()


def settled(session_id: str, look=None) -> dict | None:
    """The live mark once its models are known, waited for a while; one still waiting then says it could not read them.
    ``look`` finds the mark, the session's own when none is given (writers.mark: a Team chat's is its message's)."""
    look = look or read
    until = time.monotonic() + PENDING_SECONDS
    while (found := look(session_id)) and found.get("pending") and time.monotonic() < until:
        time.sleep(PENDING_LOOK)
    return found


def read(session_id: str) -> dict | None:
    """The live mark a private Conversation's session acts under, or None: an unknown session, a mark past its life and a
    Turn no person's own message started (presses.py) alike."""
    from . import presses
    return held(session_id) if session_id and presses.started(session_id) == presses.PERSON else None


def held(session_id: str) -> dict | None:
    """The live mark kept under this name, whatever Turn runs: a session's, or a Team chat's message's (writers.key)."""
    db = _db()
    try:
        row = db.execute("SELECT person, until, tools, access, unread, marked, members, effort, pending, events FROM owner_sessions "
                         "WHERE session_id = ?", (session_id,)).fetchone()
    finally:
        db.close()
    if not row or row[1] <= time.time():
        return None

    def kept(value):
        try:
            return json.loads(value) if isinstance(value, str) else None
        except ValueError:
            return None

    return {"person": row[0], "until": row[1], "tools": [tool for tool in (row[2] or "").split(",") if tool],
            "access": kept(row[3]), "unread": bool(row[4] or row[8]), "marked": row[5], "members": kept(row[6]), "effort": row[7],
            "pending": bool(row[8]), "events": row[9]}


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


def forget_session(session_id: str) -> int:
    """One session's mark taken off before a Turn by a non-Administrator, so the main Agent's team tools refuse that
    Turn while another Administrator's mark in another Conversation stays; answers how many."""
    if not session_id:
        return 0
    db = _db()
    try:
        with db:
            return db.execute("DELETE FROM owner_sessions WHERE session_id = ?", (session_id,)).rowcount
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
