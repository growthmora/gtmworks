"""Whose message the Turn a session is in answers, on every Agent's profile (#5051, ADR 0092): the person an Agent's
whiteboard tools act for.

Kept as each Turn begins and let go as it ends, by the Engine's own record of the message and never by its words:

- in a private Conversation, the message a person sent (presses.py says how one is known), by its row and its uid in the
  Engine's store: gtmworks knows who wrote it (``conversation_writers``), who may be another than the Conversation's person;
- in a Team chat, the author gtmworks gave the message when it sent it (writers.py);
- nobody, for a press on an Agent's page, a Routine, a board Task, another Agent's message, and a Turn the Engine began;
- unknown, for a Team chat's message with no author: a person's too long to name one, or a Turn that began by itself.

A sub-agent acts for whoever its parent's Turn answers, while that Turn runs. What cannot be told is nobody's.
"""
from __future__ import annotations

import time

from . import presses, surface, writers

PERSON, WRITER, NOBODY, UNKNOWN = "person", "writer", "nobody", "unknown"
# A Turn whose end was not told is let go after a day.
LIFE = 86400


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS turn_askers (session_id TEXT PRIMARY KEY, turn_id TEXT NOT NULL, how TEXT NOT NULL, "
               "writer TEXT NOT NULL, message_row INTEGER, message_uid TEXT, session TEXT NOT NULL, began REAL NOT NULL)")
    return db


def began(session_id="", turn_id="", user_message=None, conversation_history=None, platform="", parent_session_id="",
          **_kwargs) -> None:
    """At the start of each Turn: whose message it answers."""
    session = str(session_id or "")
    if not session:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            # First, so a Turn whose start cannot be read is never taken for the one before it.
            db.execute("DELETE FROM turn_askers WHERE session_id = ? OR began <= ?", (session, now - LIFE))
        how, writer, row, uid, chat, since = NOBODY, "", None, None, session, now
        if presses.PRESSED.match(presses._text(user_message)):
            pass
        elif surface.chat_of(platform) == writers.PLATFORM:
            found = writers.AUTHOR.match(writers.now())
            how, writer = (WRITER, found.group(1)) if found else (NOBODY if writers.named() else UNKNOWN, "")
        elif presses._sent(conversation_history):
            last = conversation_history[-1] if isinstance(conversation_history, list) and conversation_history else {}
            how, row, uid = PERSON, last.get("_row_id"), last.get("message_uid")
        elif parent_session_id:
            # A sub-agent's: its parent's own Turn, when that is running.
            held = db.execute("SELECT how, writer, message_row, message_uid, session, began FROM turn_askers WHERE session_id = ?",
                              (str(parent_session_id),)).fetchone()
            if held:
                how, writer, row, uid, chat, since = held
        with db:
            db.execute("INSERT INTO turn_askers VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                       (session, str(turn_id or ""), how, writer, row if isinstance(row, int) else None,
                        str(uid) if uid else None, chat, since))
    finally:
        db.close()


def ended(session_id="", turn_id="", **_kwargs) -> None:
    """A Turn ended: what the Engine does after it is no person's. A session that got another id in the Turn is let go too."""
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM turn_askers WHERE turn_id = ? AND turn_id != '' OR session_id = ? AND turn_id = ?",
                       (str(turn_id), str(session_id), str(turn_id)))
    finally:
        db.close()


def asking(sessions: list[str]) -> dict:
    """Whose message the Turn of a session answers, asked with the session and each one it goes on from, nearest first (a
    session gets another id when its chat is compacted, in the middle of a Turn too), as gtmworks's server reads it, and the
    Turn's own id."""
    db = _db()
    try:
        for session in sessions:
            held = db.execute("SELECT turn_id, how, writer, message_row, message_uid, session, began FROM turn_askers "
                              "WHERE session_id = ?", (session,)).fetchone()
            if held:
                turn, how, writer, row, uid, chat, since = held
                # The chat first: a sub-agent's own session is none gtmworks knows.
                return {"turn": turn, "by": {"how": how, "sessions": list(dict.fromkeys([chat, *sessions])), "began": since,
                                             **({"writer": writer} if writer else {}), **({"row": row} if row else {}),
                                             **({"uid": uid} if uid else {})}}
    finally:
        db.close()
    return {"turn": "", "by": {"how": NOBODY, "sessions": sessions, "began": 0}}
