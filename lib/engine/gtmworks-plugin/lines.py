"""A Business line's work on the Engine that the Engine's own routes cannot do: a Card's line changed by a person, and a
removed line's own Skill taken out of the Company's shared space.

A Card's Business line changed by a person (#1156, spec #1050): the Engine keeps a Card's line as its Kanban task's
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
them on the pinned Engine.

A line removed by an Administrator (#1160): gtmworks rewrites the business-lines Skill without it, and the line's own
Skill, `line-<slug>` in the Company's shared space (`cs-<company id>`), leaves too. The Engine's dashboard can make and
rewrite a Skill but has no route that deletes one, so the plugin's route (DELETE /line-skills) deletes it the way the
dashboard's own Skill routes reach a profile's Skills: under the space's profile scope
(hermes_cli.web_server_profiles._profile_scope), with tools.skill_manager_tool's _find_skill and _delete_skill, then the
skills prompt cache cleared (hermes_cli.web_routers.skills._clear_skills_prompt_cache). It deletes only a `line-<slug>`
Skill of a shared space, never another Skill or another profile's."""
from __future__ import annotations

import re

AUTHOR = "gtmworks"
PREFIX = "Line changed: "
NONE = "none"
# A line's slug as gtmworks makes it once from the line's first name: lowercase letters and digits in parts joined by one
# hyphen. `none` is Whole Company in the comment, so no line may take it as a slug.
SLUG = re.compile(r"^(?!none$)[a-z0-9]+(?:-[a-z0-9]+)*$")
# A board's slug, as Hermes normalizes it (#2162): lowercase letters, digits, hyphens and underscores.
BOARD = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
SLUG_MAX = 64
PERSON_MAX = 200
# A Company's shared space, the only profile whose line Skills the plugin deletes.
SPACE = re.compile(r"^cs-[0-9a-f]{32}$")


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


def _engine(board=None):
    """The Engine's board, as its own Kanban route opens it (plugins/kanban/dashboard/plugin_api.py _conn): the board the
    person chose (#2162), the default when none, made if a fresh install has none yet."""
    import types
    from hermes_cli import kanban_db, kanban_db_connect

    def connect():
        kanban_db.init_db(board=board)
        return kanban_db_connect.connect(board=board)
    return types.SimpleNamespace(connect=connect, write_txn=kanban_db.write_txn, add_comment=kanban_db.add_comment,
                                 _append_event=kanban_db._append_event, notify_task_updated=kanban_db.notify_task_updated)


def change(card: str, line, person: str, *, kanban=None, board=None) -> dict:
    """The Card's tenant set to `line` (a slug, or None for Whole Company) and the comment added, in one transaction.
    Answers the old and new line and whether anything changed."""
    kanban = kanban or _engine(board)
    who = person_of(person)
    if not who:
        raise ValueError("person is required")
    if line is not None and (len(line) > SLUG_MAX or not SLUG.match(line)):
        raise ValueError("line must be a line's slug, or null for Whole Company")
    if board is not None and not BOARD.match(board):
        raise ValueError("board must be a board slug")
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


def _skills():
    """The Engine's own Skill tools, as its dashboard's Skill routes use them (hermes_cli/web_routers/skills.py)."""
    import types
    from hermes_cli.web_server_profiles import _profile_scope
    from hermes_cli.web_routers.skills import _clear_skills_prompt_cache
    from tools.skill_manager_tool import _delete_skill, _find_skill
    return types.SimpleNamespace(scope=_profile_scope, find=_find_skill, delete=_delete_skill, cleared=_clear_skills_prompt_cache)


def remove_skill(space: str, slug: str, *, skills=None) -> dict:
    """The line's own Skill, `line-<slug>`, deleted from the Company's shared space `space`. A space with no such Skill
    is left as it is (`removed: False`), so a removal sent again after its Skill left is answered the same way."""
    if not isinstance(space, str) or not SPACE.match(space):
        raise ValueError("space must be a Company's shared space")
    if not isinstance(slug, str) or len(slug) > SLUG_MAX or not SLUG.match(slug):
        raise ValueError("slug must be a line's slug")
    skills = skills or _skills()
    name = f"line-{slug}"
    with skills.scope(space):
        if not skills.find(name):
            return {"space": space, "slug": slug, "removed": False}
        # absorbed_into "": a person's own prune, no Skill takes its place.
        result = skills.delete(name, "")
    if not isinstance(result, dict) or result.get("success") is not True:
        raise RuntimeError(str((result or {}).get("error") or f"Skill '{name}' could not be deleted"))
    skills.cleared()
    return {"space": space, "slug": slug, "removed": True}
