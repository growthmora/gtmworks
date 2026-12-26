"""Many Tasks of one board read whole in one answer (#4510), and which of a board's Tasks an Agent's file is on (#4814).

A board's own answer cannot say of every Task what it waits for, who parked it, when it stopped, or whose it once was
(lib/engine/board.mjs ``readBoard``, lib/company-board.mjs ``shownWithoutAgent``), so each such Task was read by itself:
``GET /tasks/{id}``, a call, a database opened and the Engine's settings read for each, on every page a person opened.

Each answer is the part of that route's own that those reads take, under its own names: the task's title, status and Agent, when it was
finished, its events, its Runs, and the Tasks it is linked to. No description, comment, attachment or diagnosis is in it, and what came of
a Task only for who asks for it, a whiteboard (#5243): the first letters of a done one's result, or of its latest summary where it has none. It leans on ``hermes_cli.kanban_db_connect``
``connect`` and ``hermes_cli.kanban_db``'s ``init_db``, ``board_exists``, ``read_board_metadata``, ``get_task``,
``list_events``, ``list_runs``, ``latest_summary``, ``parent_ids`` and ``child_ids``, as the route does.

The Library lists the files Agents made on every Task the reader sees (lib/company-card.mjs ``readTaskLibrary``), and each Task
was read whole to find that most have none. ``with_files`` names those that may have one, archived ones too, by where such a file
is told: a Run's summary (the newest is the Task's own), a comment, what a worker handed in as it finished or asked for a review, and an attachment
an Agent added. It reads the Engine's own tables for that: ``task_runs``, ``task_comments``, ``task_events`` and
``task_attachments``.
"""
from __future__ import annotations

import contextlib
import re
from dataclasses import asdict

# The most Tasks one read names; gtmworks asks for more in several.
MOST = 200
# The most letters of what came of a Task one read gives.
WORDS = 4001
# What gtmworks reads of a Run here: never its summary, its error or its worker's own fields.
RUN = ("id", "profile", "status", "outcome", "started_at", "ended_at")
# An Agent's profile, as an attachment it added names it; the Engine's own dashboard is none.
PROFILE = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")


def _engine():
    import types

    from hermes_cli import kanban_db, kanban_db_connect
    return types.SimpleNamespace(db=kanban_db, connect=kanban_db_connect.connect)


def _open(board: str, kanban):
    """A connection to the board, or None for one the Engine does not have or keeps archived."""
    db = kanban.db
    if board != "default" and (not db.board_exists(board) or db.read_board_metadata(board).get("archived")):
        return None
    db.init_db(board=board)
    return kanban.connect(board=board)


def with_files(board: str, names_file, kanban=None):
    """The ids of the board's Tasks an Agent's file may be on, in order; `names_file` says whether an Agent's words may name one
    (session_reads.py). None for a board the Engine does not have or keeps archived."""
    opened = _open(board, kanban or _engine())
    if opened is None:
        return None
    with contextlib.closing(opened) as conn:
        told = {row[0] for row in conn.execute("SELECT DISTINCT task_id, uploaded_by FROM task_attachments")
                if PROFILE.fullmatch((row[1] or "").strip()) and row[1].strip() != "dashboard"}
        told.update(row[0] for row in conn.execute(
            "SELECT DISTINCT task_id FROM task_events WHERE kind IN ('completed', 'review_requested') AND payload LIKE '%\"artifacts\"%'"))
        for words in ("SELECT task_id, summary FROM task_runs WHERE summary IS NOT NULL", "SELECT task_id, body FROM task_comments"):
            told.update(row[0] for row in conn.execute(words) if row[0] not in told and names_file(row[1]))
    return sorted(told)


def whole(board: str, tasks, kanban=None, words: int = 0):
    """What each Task named is, by id, one the board does not hold left out; None for a board the Engine does not have
    or keeps archived. ``words``: how many letters of what came of a done one are told."""
    kanban = kanban or _engine()
    db = kanban.db
    opened = _open(board, kanban)
    if opened is None:
        return None
    told, others = {}, {}

    def other(conn, task_id):
        if task_id not in others:
            others[task_id] = db.get_task(conn, task_id)
        return others[task_id]

    with contextlib.closing(opened) as conn:
        for task_id in dict.fromkeys(tasks):
            task = other(conn, task_id)
            if task is None:
                continue
            links = {"parents": db.parent_ids(conn, task_id), "children": db.child_ids(conn, task_id)}
            linked = [one for one in (other(conn, each) for each in dict.fromkeys([*links["parents"], *links["children"]])) if one]
            came = {}
            if words and task.status == "done":
                result = (task.result or "").strip()
                came = {"result": result[:words], "latest_summary": "" if result else (db.latest_summary(conn, task_id) or "").strip()[:words]}
            told[task_id] = {"task": {"id": task.id, "title": task.title, "status": task.status, "assignee": task.assignee,
                                      "completed_at": task.completed_at, **came}, "links": links,
                             "link_tasks": [{"id": one.id, "title": one.title, "status": one.status} for one in linked],
                             "events": [asdict(one) for one in db.list_events(conn, task_id)],
                             "runs": [{name: getattr(one, name) for name in RUN} for one in db.list_runs(conn, task_id)]}
    return told
