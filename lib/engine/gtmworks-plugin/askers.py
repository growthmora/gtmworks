"""Whose message the Turn a session is in answers, on every Agent's profile (#5051, ADR 0092): the person an Agent's
whiteboard tools act for.

Kept as each Turn begins and let go as it ends, by the Engine's own record of the message and never by its words:

- in a private Conversation, the message a person sent (presses.py says how one is known), by its row and its uid in the
  Engine's store: gtmworks knows who wrote it (``conversation_writers``), who may be another than the Conversation's person;
- in a Team chat, the author gtmworks gave the message when it sent it (writers.py);
- a Routine's, by the Engine's own record of the fire (routine_prints.py): no person's either, but an Administrator may have allowed
  that Routine one board (#5427, ADR 0100);
- nobody, for a press on an Agent's page, a Run a webhook began, a board Task, another Agent's message, and a Turn the Engine began;
- unknown, for a Team chat's message with no author: a person's too long to name one, or a Turn that began by itself.

A message an Outside assistant sent in the person's name (#5561) is that person's by right, and is told as such (``assistant``): it answers
no question that waits on the person. It is known by the mark gtmworks's server alone writes (lib/outside-assistant-mark.mjs).

A sub-agent acts for whoever the Turn that sent it answers, while that Turn runs: it can wait for its place and begin after it, or
go on working, and is nobody's from then on (#5277). What cannot be told is nobody's.
"""
from __future__ import annotations

import re
import sqlite3
import time

from . import auto_load, presses, routine_prints, surface, writers

PERSON, WRITER, ROUTINE, NOBODY, UNKNOWN = "person", "writer", "routine", "nobody", "unknown"
# What a sub-agent has of the Turn that sent it.
COPIED = "how, writer, message_row, message_uid, session, began, routine, print, assistant"
# The mark (lib/outside-assistant-mark.mjs): the first line of a private Conversation's message, where a person is refused one of their own, or
# in a Team chat's head beside its Member's name, which the names of the message's files stand before.
ASSISTANT = re.compile(r"\A\[from [^\[\]\r\n]{1,100}\]\r?\n|^Message from [^:\r\n]{1,100}\rfrom ", re.MULTILINE)
# A Turn whose end was not told is let go after a day.
LIFE = 86400


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS turn_askers (session_id TEXT PRIMARY KEY, turn_id TEXT NOT NULL, how TEXT NOT NULL, "
               "writer TEXT NOT NULL, message_row INTEGER, message_uid TEXT, session TEXT NOT NULL, began REAL NOT NULL, "
               "parent TEXT NOT NULL DEFAULT '', routine TEXT NOT NULL DEFAULT '', print TEXT NOT NULL DEFAULT '', assistant TEXT NOT NULL DEFAULT '')")
    had = {column[1] for column in db.execute("PRAGMA table_info(turn_askers)")}
    for name in {"parent", "routine", "print", "assistant"} - had:
        try:
            db.execute(f"ALTER TABLE turn_askers ADD COLUMN {name} TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError as error:
            # Another opener of the same moment added it.
            if "duplicate column" not in str(error).lower():
                raise
    return db


def _let_go(db, turn: str) -> None:
    """The sub-agents of a Turn that ended, and theirs, are nobody's. Their rows stay, for a session with none is asked about by
    the one it goes on from: the parent's, whose next Turn can answer another person."""
    if turn:
        db.execute("WITH RECURSIVE over(turn) AS (SELECT ? UNION SELECT one.turn_id FROM turn_askers one JOIN over ON one.parent = over.turn "
                   "WHERE one.turn_id != '') UPDATE turn_askers SET how = ?, writer = '', message_row = NULL, message_uid = NULL, routine = '', print = '' "
                   "WHERE parent IN (SELECT turn FROM over)", (turn, NOBODY))


def sent(parent_session_id="", parent_turn_id="", child_session_id="", **_kwargs) -> None:
    """As a Turn sends a sub-agent, which may wait before it begins: whose that Turn is. The Turn goes by its own id, for its chat gets
    another session when it is compacted."""
    child, turn = str(child_session_id or ""), str(parent_turn_id or "")
    if not child:
        return
    db = _db()
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM turn_askers WHERE session_id = ?", (child,))
            db.execute(f"INSERT INTO turn_askers (session_id, turn_id, {COPIED}, parent) SELECT ?, '', {COPIED}, turn_id FROM turn_askers "
                       "WHERE turn_id != '' AND turn_id = CASE WHEN ? != '' THEN ? ELSE turn_id END AND (? != '' OR session_id = ?) LIMIT 1",
                       (child, turn, turn, turn, str(parent_session_id or "")))
    finally:
        db.close()


def began(session_id="", turn_id="", user_message=None, conversation_history=None, platform="", **_kwargs) -> None:
    """At the start of each Turn: whose message it answers."""
    session = str(session_id or "")
    if not session:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            # First, so a Turn whose start cannot be read is never taken for the one before it, which has ended, told or not.
            for (before,) in db.execute("SELECT turn_id FROM turn_askers WHERE session_id = ?", (session,)).fetchall():
                _let_go(db, before)
            db.execute("DELETE FROM turn_askers WHERE session_id = ? AND turn_id != '' OR began <= ?", (session, now - LIFE))
        how, writer, row, uid, chat, since, routine, was, parent, own = NOBODY, "", None, None, session, now, "", "", "", True
        assistant = "1" if ASSISTANT.search(presses._text(user_message)) else ""
        if presses.PRESSED.match(presses._text(user_message)):
            pass
        elif surface.chat_of(platform) == writers.PLATFORM:
            found = writers.AUTHOR.match(writers.now())
            how, writer = (WRITER, found.group(1)) if found else (NOBODY if writers.named() else UNKNOWN, "")
        elif presses._sent(conversation_history):
            last = conversation_history[-1] if isinstance(conversation_history, list) and conversation_history else {}
            how, row, uid = PERSON, last.get("_row_id"), last.get("message_uid")
        elif platform == auto_load.CRON and (run := routine_prints.running(session)):
            how, routine, was = ROUTINE, run["job"], run["print"]
        else:
            # A sub-agent's, when a Turn sent it: that Turn's, never the one its chat is in by now.
            own = False
        with db:
            # What the sending left is read and this Turn written in one step: a Turn that ends beside it lets it go.
            db.execute("BEGIN IMMEDIATE")
            held = db.execute(f"SELECT {COPIED}, parent FROM turn_askers WHERE session_id = ?", (session,)).fetchone()
            if held and not own:
                how, writer, row, uid, chat, since, routine, was, assistant, parent = held
            db.execute("DELETE FROM turn_askers WHERE session_id = ?", (session,))
            db.execute(f"INSERT INTO turn_askers (session_id, turn_id, {COPIED}, parent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (session, str(turn_id or ""), how, writer, row if isinstance(row, int) else None,
                        str(uid) if uid else None, chat, since, routine, was, assistant, parent))
    finally:
        db.close()


def ended(session_id="", turn_id="", **_kwargs) -> None:
    """A Turn ended: what the Engine does after it is no person's. A session that got another id in the Turn is let go too."""
    db = _db()
    try:
        with db:
            _let_go(db, str(turn_id or ""))
            db.execute("DELETE FROM turn_askers WHERE turn_id = ? AND turn_id != '' OR session_id = ? AND turn_id = ?",
                       (str(turn_id), str(session_id), str(turn_id)))
    finally:
        db.close()


def asking(sessions: list[str]) -> dict:
    """Whose message the Turn of a session answers, asked with the session and each one it goes on from, nearest first (a
    session gets another id when its chat is compacted, in the middle of a Turn too), as gtmworks's server reads it, the Turn's
    own id, and whether another Turn sent it."""
    db = _db()
    try:
        for session in sessions:
            held = db.execute(f"SELECT turn_id, {COPIED}, parent FROM turn_askers WHERE session_id = ?", (session,)).fetchone()
            if held:
                turn, how, writer, row, uid, chat, since, routine, was, assistant, parent = held
                # The chat first: a sub-agent's own session is none gtmworks knows.
                return {"turn": turn, "child": bool(parent), "by": {"how": how, "sessions": list(dict.fromkeys([chat, *sessions])), "began": since,
                                             **({"writer": writer} if writer else {}), **({"row": row} if row else {}),
                                             **({"uid": uid} if uid else {}), **({"assistant": True} if assistant else {}),
                                             # A Routine as it was when its Run began, and as it is now: it may be changed while it runs.
                                             **({"routine": routine, "print": was, "now": routine_prints.now(routine)} if how == ROUTINE else {})}}
    finally:
        db.close()
    return {"turn": "", "child": False, "by": {"how": NOBODY, "sessions": sessions, "began": 0}}
