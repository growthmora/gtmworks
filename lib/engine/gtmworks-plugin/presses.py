"""A Turn no person's own words started: a press on a button of a page an Agent made, whose words the Agent wrote (#4565), or
the news of a Task made in the chat, whose words are its worker's (#4787).

A press is a message from the person who pressed, and gtmworks's server writes it under a marker line of its own,
``[pressed on <page>]`` (lib/page-press.mjs). It never carries an Administrator's right: the words are an Agent's, and a page or
a file that Agent read may have put them there. gtmworks leaves no mark for such a message, but a mark is the session's
(marks.py), so one written while the Turn runs, for the Administrator's own next message, would reach it. The Engine tells
the ``pre_llm_call`` hook the message each Turn answers, so the plugin keeps which sessions are in a press's Turn, and
``marks.read`` finds no mark for them until their next Turn begins. The line is in the message itself: Try again, Regenerate
and a rate limit's retry send it too.

Hermes wakes the chat a Task was made in with a message of its own (lib/kanban-notice.mjs), which holds what the Task's worker
wrote. An Administrator's mark may still be live then, so it is left out the same way.
"""
from __future__ import annotations

import re
import time

NAME = "gtmworks"
# The marker line at the head of a private Conversation's message, or after a Team chat's own head (lib/team-chat.ts). A
# person who types it by hand only gives up their own right for that Turn.
PRESSED = re.compile(r"\A(?:Message from [^:\n]{1,220}: ?)?\[pressed on [^\[\]\r\n]{1,100}\]\r?\n")
# The two forms of that message: the gateway's (locales/en.yaml gateway.kanban.wake) and the chat socket's (tui_gateway/
# session_notifications.py _format_kanban_event_text).
TASK_NEWS = re.compile(r"\A(?:\[kanban\] Task \S+ |[✔⏸✖⏱🔄] (?:\[[^\]\n]*\] )?(?:@\S+ )?Kanban t_)")
# A Turn's end is not told here, so a session whose next Turn never begins is let go after a day.
LIFE = 86400


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS pressed_sessions (session_id TEXT PRIMARY KEY, began REAL NOT NULL)")
    return db


def _text(message) -> str:
    """The words of a message as the Engine hands it: text, or the text of its parts."""
    if isinstance(message, str):
        return message
    parts = message if isinstance(message, list) else []
    return "\n".join(str(part.get("text") or "") for part in parts if isinstance(part, dict) and part.get("type") == "text")


def began(session_id="", user_message=None, **_kwargs) -> None:
    """At the start of each Turn of the main Agent: whether a press or a Task's news started it."""
    session = str(session_id or "")
    if not session:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM pressed_sessions WHERE session_id = ? OR began <= ?", (session, now - LIFE))
            words = _text(user_message)
            if PRESSED.match(words) or TASK_NEWS.match(words):
                db.execute("INSERT INTO pressed_sessions VALUES (?, ?)", (session, now))
    finally:
        db.close()


def now(session_id: str) -> bool:
    """Whether the Turn this session is in was started by a press or a Task's news."""
    db = _db()
    try:
        return db.execute("SELECT 1 FROM pressed_sessions WHERE session_id = ?", (str(session_id),)).fetchone() is not None
    finally:
        db.close()
