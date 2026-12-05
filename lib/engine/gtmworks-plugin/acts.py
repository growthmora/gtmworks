"""What each team tool of the main Agent carried out (#1134, spec #1124), kept in the plugin's own data of the main
Agent's profile (plugins/plugin_storage.py: <profile>/plugin-data/gtmworks/data.db), never in the plugin's folder, which
a release replaces.

One row per act that changed something: which tool, the session it was asked in, the person the session was marked for,
the Agent it touched and what changed. gtmworks reads them through the plugin's route (dashboard/plugin_api.py,
GET /agent-acts) as it reads the Agents the tool made, and writes the Activity log entry with the person's name
(lib/agent-acts.mjs). A refusal or an unchanged value records nothing: no act was carried out.

An instruction's text is never kept here, only how long it was before and after; the session itself holds what the main
Agent told the person. The table is capped, so an install that never reads it cannot grow it without end.
"""
from __future__ import annotations

import time
import uuid

NAME = "gtmworks"
KEEP = 1000
NEWEST = 200


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS agent_acts (id TEXT PRIMARY KEY, tool TEXT NOT NULL, session_id TEXT NOT NULL, "
               "person TEXT NOT NULL, agent_profile TEXT NOT NULL, agent_name TEXT NOT NULL, setting TEXT NOT NULL, "
               "old_value TEXT, new_value TEXT, old_chars INTEGER, new_chars INTEGER, at REAL NOT NULL)")
    return db


def add(tool: str, session_id: str, person: str, agent_profile: str, agent_name: str, setting: str,
        old=None, new=None, old_chars=None, new_chars=None) -> str:
    """One act carried out; answers its id, which gtmworks writes the Activity log once by."""
    act = uuid.uuid4().hex
    db = _db()
    try:
        with db:
            db.execute("INSERT INTO agent_acts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (act, tool, str(session_id), str(person), str(agent_profile), str(agent_name), str(setting),
                        None if old is None else str(old), None if new is None else str(new),
                        old_chars, new_chars, time.time()))
            db.execute("DELETE FROM agent_acts WHERE id NOT IN (SELECT id FROM agent_acts ORDER BY at DESC LIMIT ?)", (KEEP,))
    finally:
        # A raise from here on means the act is not kept: the tool then says its Activity log line is missing (#1447).
        # Closing after the commit cannot undo it, so a close that fails is never taken for a write that failed.
        try:
            db.close()
        except Exception:  # noqa: BLE001 - the act is already committed or already rolled back
            pass
    return act


def listed(session=None, limit=NEWEST, after=None) -> list[dict]:
    """The newest acts, a session's own when one is named, newest first. With `after`, the acts after that rowid in the
    order they were kept, oldest first, so a reader that missed a page reads on instead of stopping at the newest 200."""
    rows = max(1, min(int(limit or NEWEST), 500))
    fields = ("rowid, id, tool, session_id, person, agent_profile, agent_name, setting, old_value, new_value, old_chars, "
              "new_chars, at")
    db = _db()
    try:
        if after is not None:
            start = max(int(after), 0)
            if session:
                cursor = db.execute(f"SELECT {fields} FROM agent_acts WHERE rowid > ? AND session_id = ? "
                                    "ORDER BY rowid ASC LIMIT ?", (start, str(session), rows))
            else:
                cursor = db.execute(f"SELECT {fields} FROM agent_acts WHERE rowid > ? ORDER BY rowid ASC LIMIT ?",
                                    (start, rows))
        elif session:
            cursor = db.execute(f"SELECT {fields} FROM agent_acts WHERE session_id = ? ORDER BY at DESC, rowid DESC LIMIT ?",
                                (str(session), rows))
        else:
            cursor = db.execute(f"SELECT {fields} FROM agent_acts ORDER BY at DESC, rowid DESC LIMIT ?", (rows,))
        return [{"seq": r[0], "id": r[1], "tool": r[2], "session": r[3], "person": r[4], "agent_profile": r[5],
                 "agent_name": r[6], "setting": r[7], "old": r[8], "new": r[9], "old_chars": r[10], "new_chars": r[11],
                 "at": r[12]} for r in cursor]
    finally:
        db.close()
