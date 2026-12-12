"""A Task's title or description edited by a person through gtmworks, with who made the edit (#2977, decision 0179: "no
versions, yes to who edited").

The Engine logs an edit of a Task as an `edited` event that names no one: its dashboard's PATCH writes no payload, and
edit_task writes the field names only. Who wrote is about people (ADR 0033), and gtmworks knows the person, so the
plugin's route (dashboard/plugin_api.py, POST /card-edits) makes the edit itself, the way the Engine's own dashboard does
(plugins/kanban/dashboard/plugin_api.py _patch_title_body): one UPDATE of the task and one `edited` event in the same
write, then the Engine's post-commit observer with the field names. The event's payload is

    {"fields": ["title"] | ["body"], "by": "<person>"}

and holds no text, old or new: no versions are kept (#846). The edit is made only over the text the person read (`was`):
one changed since by another person or an Agent is refused (Stale), never written over.

It leans on the Engine's Kanban internals (hermes_cli.kanban_db_connect.connect, and hermes_cli.kanban_db's init_db,
write_txn, _append_event and notify_task_updated), as lines.py does, which a pin bump may move."""
from __future__ import annotations

import re

PERSON_MAX = 200
TITLE_MAX = 500
BODY_MAX = 20000
# A board's slug, as Hermes normalizes it (#2162).
BOARD = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


class Unknown(Exception):
    """The board holds no Card by that id."""


class Stale(Exception):
    """The field is no longer the text the person read."""


def person_of(value) -> str:
    """The person's name on one line, as the event holds it."""
    return " ".join(str(value or "").split())[:PERSON_MAX]


def _engine(board=None):
    """The Engine's board, as its own Kanban route opens it (plugins/kanban/dashboard/plugin_api.py _conn)."""
    import types
    from hermes_cli import kanban_db, kanban_db_connect

    def connect():
        kanban_db.init_db(board=board)
        return kanban_db_connect.connect(board=board)
    return types.SimpleNamespace(connect=connect, write_txn=kanban_db.write_txn, _append_event=kanban_db._append_event,
                                 notify_task_updated=kanban_db.notify_task_updated)


def edit(card: str, person: str, *, title=None, body=None, was=None, kanban=None, board=None) -> dict:
    """The Card's title or body (exactly one) set, over `was`, and its `edited` event naming `person`, in one write."""
    who = person_of(person)
    if not who:
        raise ValueError("person is required")
    if (title is None) == (body is None):
        raise ValueError("exactly one of title or body")
    if not isinstance(was, str):
        raise ValueError("was is required")
    if board is not None and not BOARD.match(board):
        raise ValueError("board must be a board slug")
    if title is not None:
        if not isinstance(title, str) or not title.strip() or len(title.strip()) > TITLE_MAX:
            raise ValueError("title cannot be empty")
        field, value, read = "title", title.strip(), was.strip()
    else:
        if not isinstance(body, str) or len(body) > BODY_MAX:
            raise ValueError("body is too long")
        field, value, read = "body", body, was
    kanban = kanban or _engine(board)
    conn = kanban.connect()
    try:
        with kanban.write_txn(conn):
            row = conn.execute(f"SELECT {field} FROM tasks WHERE id = ?", (card,)).fetchone()
            if row is None:
                raise Unknown(card)
            held = row[0] or ""
            if held != read:
                raise Stale(card)
            conn.execute(f"UPDATE tasks SET {field} = ? WHERE id = ?", (value, card))
            kanban._append_event(conn, card, "edited", {"fields": [field], "by": who})
        kanban.notify_task_updated(conn, card, (field,), board=board)
        return {"card": card, "fields": [field], "by": who}
    finally:
        conn.close()
