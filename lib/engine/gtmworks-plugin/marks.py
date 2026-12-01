"""Which sessions are an Owner's (#884), kept in the plugin's own data of the main Agent's profile
(plugins/plugin_storage.py: <profile>/plugin-data/gtmworks/data.db), never in the plugin's folder, which a release
replaces. The plugin's route writes a mark (dashboard/plugin_api.py) and the tool reads it, both inside the Engine.
When a person stops being an Owner, gtmworks takes every mark of theirs off through the same route (#886).

A mark has a short life: gtmworks marks a session again before each Run it starts, so a mark that was never taken off
(a missed removal) ends by itself."""
from __future__ import annotations

import json
import time

NAME = "gtmworks"
# How long a mark lasts when gtmworks names no life, and the longest it may name.
DEFAULT_SECONDS = 900
LONGEST_SECONDS = 3600


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS owner_sessions (session_id TEXT PRIMARY KEY, person TEXT NOT NULL, "
               "marked REAL NOT NULL, until REAL NOT NULL, access TEXT, unread INTEGER NOT NULL DEFAULT 0)")
    # A mark set before #1134 has no access list or unread flag; a release adds them to the profile's own store in place.
    columns = {row[1] for row in db.execute("PRAGMA table_info(owner_sessions)")}
    if "access" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN access TEXT")
    if "unread" not in columns:
        db.execute("ALTER TABLE owner_sessions ADD COLUMN unread INTEGER NOT NULL DEFAULT 0")
    return db


def life(seconds) -> float:
    """The life gtmworks asked for, within 1 second and LONGEST_SECONDS; none is DEFAULT_SECONDS."""
    if seconds is None:
        return float(DEFAULT_SECONDS)
    return float(min(max(int(seconds), 1), LONGEST_SECONDS))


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


def mark(session_id: str, person: str, seconds=None, access=None, unread=False) -> float:
    now = time.time()
    until = now + life(seconds)
    offered = _access(access)
    db = _db()
    try:
        with db:
            db.execute("INSERT OR REPLACE INTO owner_sessions VALUES (?, ?, ?, ?, ?, ?)",
                       (session_id, person, now, until, None if offered is None else json.dumps(offered, separators=(",", ":")),
                        1 if unread else 0))
    finally:
        db.close()
    return until


def read(session_id: str) -> dict | None:
    """The live mark of a session, or None: an unknown session and a mark past its life alike."""
    if not session_id:
        return None
    db = _db()
    try:
        row = db.execute("SELECT person, until, access, unread FROM owner_sessions WHERE session_id = ?",
                         (session_id,)).fetchone()
    finally:
        db.close()
    if not row or row[1] <= time.time():
        return None
    try:
        access = json.loads(row[2]) if isinstance(row[2], str) else None
    except ValueError:
        access = None
    return {"person": row[0], "until": row[1], "access": access, "unread": bool(row[3])}


def forget(person: str) -> int:
    """Every mark of a person taken off, so their sessions' next call of the tool is refused; answers how many."""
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
        return [{"session_id": r[0], "person": r[1], "until": r[2]}
                for r in db.execute("SELECT session_id, person, until FROM owner_sessions ORDER BY marked")]
    finally:
        db.close()
