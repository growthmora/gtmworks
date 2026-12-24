"""Many Tasks of one board read whole in one answer (#4510).

A board's own answer cannot say of every Task what it waits for, who parked it, when it stopped, or whose it once was
(lib/engine/board.mjs ``readBoard``, lib/company-board.mjs ``shownWithoutAgent``), so each such Task was read by itself:
``GET /tasks/{id}``, a call, a database opened and the Engine's settings read for each, on every page a person opened.

Each answer is the part of that route's own that those reads take, under its own names: the task's title and status, its events,
its Runs, and the Tasks it is linked to. No description, comment, attachment, diagnosis or summary is in it. It leans on ``hermes_cli.kanban_db_connect``
``connect`` and ``hermes_cli.kanban_db``'s ``init_db``, ``board_exists``, ``read_board_metadata``, ``get_task``,
``list_events``, ``list_runs``, ``parent_ids`` and ``child_ids``, as the route does.
"""
from __future__ import annotations

import contextlib
from dataclasses import asdict

# The most Tasks one read names; gtmworks asks for more in several.
MOST = 200
# What gtmworks reads of a Run here: never its summary, its error or its worker's own fields.
RUN = ("id", "profile", "status", "outcome", "started_at", "ended_at")


def _engine():
    import types

    from hermes_cli import kanban_db, kanban_db_connect
    return types.SimpleNamespace(db=kanban_db, connect=kanban_db_connect.connect)


def whole(board: str, tasks, kanban=None):
    """What each Task named is, by id, one the board does not hold left out; None for a board the Engine does not have
    or keeps archived."""
    kanban = kanban or _engine()
    db = kanban.db
    if board != "default" and (not db.board_exists(board) or db.read_board_metadata(board).get("archived")):
        return None
    db.init_db(board=board)
    told, others = {}, {}

    def other(conn, task_id):
        if task_id not in others:
            others[task_id] = db.get_task(conn, task_id)
        return others[task_id]

    with contextlib.closing(kanban.connect(board=board)) as conn:
        for task_id in dict.fromkeys(tasks):
            task = other(conn, task_id)
            if task is None:
                continue
            links = {"parents": db.parent_ids(conn, task_id), "children": db.child_ids(conn, task_id)}
            linked = [one for one in (other(conn, each) for each in dict.fromkeys([*links["parents"], *links["children"]])) if one]
            told[task_id] = {"task": {"id": task.id, "title": task.title, "status": task.status}, "links": links,
                             "link_tasks": [{"id": one.id, "title": one.title, "status": one.status} for one in linked],
                             "events": [asdict(one) for one in db.list_events(conn, task_id)],
                             "runs": [{name: getattr(one, name) for name in RUN} for one in db.list_runs(conn, task_id)]}
    return told
