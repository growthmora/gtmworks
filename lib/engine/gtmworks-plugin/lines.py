"""A Card's Business line changed by a person (#1156, spec #1050): the Engine keeps a Card's line as its Kanban task's
`tenant`, and has no route that changes it. The plugin's route (dashboard/plugin_api.py, POST /card-lines) sets it to a
line's slug or to none (Whole Company) and, in the same write, adds one comment on the Card in the fixed form below, so
the corrections people make can be counted with a plain search of the Card comments (docs/engine-probes/plugin-tool.md,
section 11).

The comment, under the author `gtmworks`:

    Line changed: <old> -> <new>, by <person>

where <old> and <new> are a line's slug, or `none` for Whole Company. An old value that is not a line (a name from before
lines) is written as the Card held it. A call that names the line the Card already has changes nothing and adds no
comment, so every comment is one real change.

It leans on the Engine's Kanban internals (hermes_cli.kanban_db_connect.connect, and hermes_cli.kanban_db's init_db,
write_txn, add_comment, _append_event and notify_task_updated), which a pin bump may move; the plugin-tool probe checks
them on the pinned Engine."""
from __future__ import annotations

import re

AUTHOR = "gtmworks"
PREFIX = "Line changed: "
NONE = "none"
# A line's slug as gtmworks makes it once from the line's first name: lowercase letters and digits in parts joined by one
# hyphen. `none` is Whole Company in the comment, so no line may take it as a slug.
SLUG = re.compile(r"^(?!none$)[a-z0-9]+(?:-[a-z0-9]+)*$")
SLUG_MAX = 64
PERSON_MAX = 200


class Unknown(Exception):
    """The board holds no Card by that id."""


class Archived(Exception):
    """The Card is archived: it keeps the line it had."""


def comment(old, new, person: str) -> str:
    """The fixed form of the comment a change leaves."""
    return f"{PREFIX}{_collapsed(old) or NONE} -> {new or NONE}, by {person}"


def _collapsed(value) -> str:
    return " ".join(str(value or "").split())


def person_of(value: str) -> str:
    """The person's name on one line, as the comment holds it."""
    return _collapsed(value)[:PERSON_MAX]


def _engine():
    """The Engine's board, as its own Kanban route opens it (plugins/kanban/dashboard/plugin_api.py _conn): the default
    board, made if a fresh install has none yet."""
    import types
    from hermes_cli import kanban_db, kanban_db_connect

    def connect():
        kanban_db.init_db()
        return kanban_db_connect.connect()
    return types.SimpleNamespace(connect=connect, write_txn=kanban_db.write_txn, add_comment=kanban_db.add_comment,
                                 _append_event=kanban_db._append_event, notify_task_updated=kanban_db.notify_task_updated)


def change(card: str, line, person: str, *, kanban=None) -> dict:
    """The Card's tenant set to `line` (a slug, or None for Whole Company) and the comment added, in one transaction.
    Answers the old and new line and whether anything changed."""
    kanban = kanban or _engine()
    who = person_of(person)
    if not who:
        raise ValueError("person is required")
    if line is not None and (len(line) > SLUG_MAX or not SLUG.match(line)):
        raise ValueError("line must be a line's slug, or null for Whole Company")
    conn = kanban.connect()
    try:
        with kanban.write_txn(conn):
            row = conn.execute("SELECT tenant, status FROM tasks WHERE id = ?", (card,)).fetchone()
            if row is None:
                raise Unknown(card)
            old = row[0] if isinstance(row[0], str) and row[0].strip() else None
            if row[1] == "archived":
                raise Archived(card)
            if old == line:
                return {"card": card, "old": old, "new": line, "changed": False, "comment": None}
            conn.execute("UPDATE tasks SET tenant = ? WHERE id = ?", (line, card))
            kanban._append_event(conn, card, "edited", {"fields": ["tenant"]})
            # add_comment opens a savepoint inside this transaction (allow_nested) and records its own `commented`.
            body = comment(old, line, who)
            comment_id = kanban.add_comment(conn, card, AUTHOR, body)
        kanban.notify_task_updated(conn, card, ("tenant",))
        return {"card": card, "old": old, "new": line, "changed": True, "comment": {"id": comment_id, "author": AUTHOR, "body": body}}
    finally:
        conn.close()
