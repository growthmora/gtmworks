"""What started the Turn a session is in: a person's own message, a press on a button of a page an Agent made, or the Engine
itself. In a private Conversation only the first may carry an Administrator's right (ADR 0085, marks.read).

An Administrator's mark is the session's (marks.py), so it outlives the Turn it was written for, and one written for the
person's next message is there while another Turn still runs. So the plugin keeps, as each Turn begins, what started it, and
asks that of the Turn before it asks the mark.

- **A person's own message** is known by the Engine's own record of it, never by its words: a message sent on the chat's
  socket is written to the session as it is sent, and the Turn it starts is handed that record (``SENT``,
  tui_gateway/session_workdir.py ``_write_submit_user_row``), also when it waited in the queue, is run again or is retried at a
  rate limit's reset. One the Engine passed on to its other process, behind a Turn of that one's, runs as its viewer's own
  (gateway/session_ingress.py ``viewer_turn``).
- **A press** is a message from the person who pressed (#4565), and gtmworks's server writes it under a marker line of its own,
  ``[pressed on <page>]`` (lib/page-press.mjs). Its words are the Agent's, so it has no right, whoever pressed. The line is in
  the message itself: Try again, Regenerate and a rate limit's retry send it too.
- **The Engine** starts Turns of its own: a background command or a sub-agent ended, a Task made in the chat has news, a goal,
  a loop or a heartbeat goes on, or a Turn a restart cut is taken up again. They are not listed here: whatever is not a
  person's message is the Engine's, a kind it does not have yet included, and so is a Turn whose start was not seen.

docs/engine-probes/own-turn.md asks each of the pinned Engine.
"""
from __future__ import annotations

import re
import time

from . import surface

# The marker line at the head of a private Conversation's message, or after a Team chat's own head (lib/team-chat.ts). A
# person who types it by hand only gives up their own right for that Turn.
PRESSED = re.compile(r"\A(?:Message from [^:\n]{1,220}: ?)?\[pressed on [^\[\]\r\n]{1,100}\]\r?\n")
# The two forms of the message that brings a Task's news (lib/kanban-notice.mjs), for what is told or drawn of one: the
# gateway's (locales/en.yaml gateway.kanban.wake) and the chat socket's (tui_gateway/session_notifications.py
# _format_kanban_event_text).
TASK_NEWS = re.compile(r"\A(?:\[kanban\] Task \S+ |[✔⏸✖⏱🔄] (?:\[[^\]\n]*\] )?(?:@\S+ )?Kanban t_)")
# The mark the Engine leaves on the record of a message written as it was sent.
SENT = "_submit_row_session_id"
PERSON, PRESS, ENGINE = "person", "press", "engine"
# A Turn of a Team chat no press started: who wrote its message is told another way (writers.py).
CHAT = "chat"
# The head of a person's message there.
HEADED = re.compile(r"\AMessage from ")
# A Turn whose end was not told is let go after a day.
LIFE = 86400


def _db():
    from . import store
    db = store.opened()
    # What was kept in its place before: the Turns a press or a Task's news started, by name.
    db.execute("DROP TABLE IF EXISTS pressed_sessions")
    db.execute("CREATE TABLE IF NOT EXISTS turn_starts (session_id TEXT PRIMARY KEY, turn_id TEXT NOT NULL, "
               "started TEXT NOT NULL, began REAL NOT NULL, headed INTEGER NOT NULL DEFAULT 0)")
    if "headed" not in {row[1] for row in db.execute("PRAGMA table_info(turn_starts)")}:
        db.execute("ALTER TABLE turn_starts ADD COLUMN headed INTEGER NOT NULL DEFAULT 0")
    return db


def _text(message) -> str:
    """The words of a message as the Engine hands it: text, or the text of its parts."""
    if isinstance(message, str):
        return message
    parts = message if isinstance(message, list) else []
    return "\n".join(str(part.get("text") or "") for part in parts if isinstance(part, dict) and part.get("type") == "text")


def _sent(conversation_history) -> bool:
    """Whether the message this Turn answers, the last of its history, was sent by a person."""
    last = conversation_history[-1] if isinstance(conversation_history, list) and conversation_history else None
    if isinstance(last, dict) and last.get("role") == "user" and last.get(SENT):
        return True
    try:
        from gateway.session_ingress import viewer_turn
        return viewer_turn.get() is not None
    except Exception:  # noqa: BLE001 - what cannot be proved gives no right
        return False


def began(session_id="", turn_id="", user_message=None, conversation_history=None, platform="", **_kwargs) -> None:
    """At the start of each Turn of the main Agent: what started it."""
    session = str(session_id or "")
    if not session:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            # First, so a Turn whose start cannot be read is never taken for the one before it.
            db.execute("DELETE FROM turn_starts WHERE session_id = ? OR began <= ?", (session, now - LIFE))
        started = (PRESS if PRESSED.match(_text(user_message)) else CHAT if surface.chat_of(platform) == "cli"
                   else PERSON if _sent(conversation_history) else ENGINE)
        with db:
            db.execute("INSERT INTO turn_starts (session_id, turn_id, started, began, headed) VALUES (?, ?, ?, ?, ?)",
                       (session, str(turn_id or ""), started, now, int(bool(HEADED.match(_text(user_message))))))
    finally:
        db.close()


def ended(session_id="", turn_id="", **_kwargs) -> None:
    """A Turn ended: what the Engine does in the session after it, before the next one begins, is no person's."""
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM turn_starts WHERE session_id = ? AND turn_id = ?", (str(session_id), str(turn_id)))
    finally:
        db.close()


def headed(session_id: str) -> bool:
    """Whether a Team chat's Turn answers a message that begins as a person's does (lib/team-chat.ts). It may only take a right away."""
    return _kept(session_id, "headed") == 1


def started(session_id: str) -> str:
    """What started the Turn this session is in: PERSON, PRESS, CHAT or ENGINE; ENGINE when its start was not seen."""
    return _kept(session_id, "started") or ENGINE


def _kept(session_id: str, column: str):
    db = _db()
    try:
        row = db.execute(f"SELECT {column} FROM turn_starts WHERE session_id = ?", (str(session_id),)).fetchone()
    finally:
        db.close()
    return row[0] if row else None
