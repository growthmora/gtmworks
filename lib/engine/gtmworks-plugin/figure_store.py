"""What gtmworks's plugin keeps of a Company's Saved figures and Targets (#5940, ADR 0102, ADR 0112), in the main profile's plugin data
(ADR 0039): each figure with every version of its question, its readings, the Agents' checks and doubts, the Targets and their verdicts.

Who switched a figure on, put a correction in place or set a Target is about a person and is gtmworks's own (public.figure_presses): here
stands only the press's id. A reading, a check and a verdict are never written over. Every function works on an open store
(`opened`), the main profile's, and a day is written YYYY-MM-DD.
"""
from __future__ import annotations

import contextlib
import json

TABLES = (
    "figures (id TEXT PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL, window TEXT NOT NULL, better TEXT NOT NULL, off_at REAL, off_press TEXT)",
    # `placed_on` is the day a version was put in use, none while it waits. `path` and the two `left_` are none when there is none.
    "figure_versions (figure TEXT NOT NULL, version INTEGER NOT NULL, sentence TEXT NOT NULL, app TEXT NOT NULL, tool TEXT NOT NULL, question TEXT NOT NULL, "
    "path TEXT, left_words TEXT, left_question TEXT, reader TEXT NOT NULL, by TEXT NOT NULL, why TEXT, at REAL NOT NULL, placed_on TEXT, press TEXT, "
    "PRIMARY KEY (figure, version))",
    "figure_readings (n INTEGER PRIMARY KEY AUTOINCREMENT, figure TEXT NOT NULL, version INTEGER NOT NULL, since TEXT NOT NULL, until TEXT NOT NULL, "
    "value TEXT NOT NULL, left_out TEXT, at REAL NOT NULL, app TEXT NOT NULL, tool TEXT NOT NULL, reader TEXT NOT NULL)",
    # A window that could not be read, since when and why, until it is.
    "figure_unread (figure TEXT NOT NULL, version INTEGER NOT NULL, since TEXT NOT NULL, why TEXT NOT NULL, said TEXT, began REAL NOT NULL, at REAL NOT NULL, "
    "PRIMARY KEY (figure, version, since))",
    "figure_checks (n INTEGER PRIMARY KEY AUTOINCREMENT, figure TEXT NOT NULL, version INTEGER NOT NULL, by TEXT NOT NULL, since TEXT NOT NULL, until TEXT NOT NULL, "
    "ours TEXT NOT NULL, theirs TEXT NOT NULL, words TEXT NOT NULL, at REAL NOT NULL)",
    "figure_doubts (figure TEXT NOT NULL, version INTEGER NOT NULL, by TEXT NOT NULL, since TEXT NOT NULL, until TEXT NOT NULL, value TEXT NOT NULL, words TEXT NOT NULL, "
    "at REAL NOT NULL, PRIMARY KEY (figure, version, by))",
    # The Agent that looks after a figure, one of the page's own included. A press is none where an Agent proposed it.
    "figure_care (key TEXT PRIMARY KEY, profile TEXT NOT NULL, press TEXT, at REAL NOT NULL)",
    # A Target from a window on, or for that one window (`only`). A number of none ends the one before it.
    "figure_targets (key TEXT NOT NULL, window TEXT NOT NULL, since TEXT NOT NULL, only INTEGER NOT NULL, number TEXT, unit TEXT, press TEXT NOT NULL, at REAL NOT NULL, "
    "PRIMARY KEY (key, window, since, only))",
    "figure_verdicts (key TEXT NOT NULL, window TEXT NOT NULL, since TEXT NOT NULL, until TEXT NOT NULL, number TEXT NOT NULL, unit TEXT, way TEXT NOT NULL, value TEXT NOT NULL, "
    "reached INTEGER NOT NULL, missed TEXT NOT NULL, version INTEGER, read_at REAL NOT NULL, press TEXT NOT NULL, PRIMARY KEY (key, window, since))",
    # When the watch last tried something, so that an App that fails is not asked at every round.
    "figure_tries (key TEXT PRIMARY KEY, at REAL NOT NULL)",
    # Whose figures these are, as gtmworks last named them: the watch has nobody's request to read them from.
    "figure_company (one INTEGER PRIMARY KEY CHECK (one = 1), profiles TEXT NOT NULL, zone TEXT)",
)
OF_FIGURE = ("figure_versions", "figure_readings", "figure_unread", "figure_checks", "figure_doubts")


@contextlib.contextmanager
def opened():
    """The entered profile's store with these tables, in one change that no other opener's comes between."""
    from . import store
    db = store.opened()
    try:
        for table in TABLES:
            db.execute(f"CREATE TABLE IF NOT EXISTS {table}")
        db.commit()
        db.execute("BEGIN IMMEDIATE")
        try:
            yield db
        except BaseException:
            db.rollback()
            raise
        db.commit()
    finally:
        db.close()


def rows(db, sql: str, *values) -> list[dict]:
    found = db.execute(sql, values)
    names = [column[0] for column in found.description]
    return [dict(zip(names, row)) for row in found.fetchall()]


def one(db, sql: str, *values) -> dict | None:
    return next(iter(rows(db, sql, *values)), None)


def put(db, table: str, **values) -> None:
    db.execute(f"INSERT OR REPLACE INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})", tuple(values.values()))


def live(db) -> list[dict]:
    """The figures not switched off, each with its versions, the oldest first."""
    found = rows(db, "SELECT * FROM figures WHERE off_at IS NULL ORDER BY rowid")
    return [{**figure, "versions": versions(db, figure["id"])} for figure in found]


def figure(db, name: str) -> dict | None:
    """A live figure by its id or its name, however its letters are written."""
    return next((found for found in live(db) if name == found["id"] or name.casefold() == found["name"].casefold()), None)


def versions(db, figure_id: str) -> list[dict]:
    return [{**row, **{name: json.loads(row[name]) if row[name] else None for name in ("question", "path", "left_question")}}
            for row in rows(db, "SELECT * FROM figure_versions WHERE figure = ? ORDER BY version", figure_id)]


def in_use(found: dict) -> dict | None:
    return next((row for row in reversed(found["versions"]) if row["placed_on"]), None)


def waiting(found: dict) -> dict | None:
    """The version that waits for an Administrator: a new figure, or a correction of one in use."""
    return next((row for row in found["versions"] if not row["placed_on"]), None)


def forget(db, figure_id: str) -> None:
    """A figure that was never in use, with all that was worked out for it."""
    for table in OF_FIGURE:
        db.execute(f"DELETE FROM {table} WHERE figure = ?", (figure_id,))
    db.execute("DELETE FROM figure_care WHERE key = ?", (figure_id,))
    db.execute("DELETE FROM figures WHERE id = ?", (figure_id,))


def forget_version(db, figure_id: str, version: int) -> None:
    for table in OF_FIGURE:
        db.execute(f"DELETE FROM {table} WHERE figure = ? AND version = ?", (figure_id, version))


def reading(db, figure_id: str, version: int, since: str) -> dict | None:
    """The last reading of a window by one version."""
    return one(db, "SELECT * FROM figure_readings WHERE figure = ? AND version = ? AND since = ? ORDER BY n DESC LIMIT 1", figure_id, version, since)


def unread(db, figure_id: str, version: int, since: str) -> dict | None:
    return one(db, "SELECT * FROM figure_unread WHERE figure = ? AND version = ? AND since = ?", figure_id, version, since)


def care(db, key: str) -> dict | None:
    return one(db, "SELECT * FROM figure_care WHERE key = ?", key)


def target(db, key: str, window: str, since: str) -> dict | None:
    """The Target one window has: its own, or the last one that holds from a window on."""
    own = one(db, "SELECT * FROM figure_targets WHERE key = ? AND window = ? AND only = 1 AND since = ?", key, window, since)
    found = own or one(db, "SELECT * FROM figure_targets WHERE key = ? AND window = ? AND only = 0 AND since <= ? ORDER BY since DESC LIMIT 1", key, window, since)
    return found if found and found["number"] is not None else None


def tried(db, key: str, now: float, every: float) -> bool:
    """Whether this was tried less than `every` seconds ago; when it was not, it is now."""
    last = one(db, "SELECT at FROM figure_tries WHERE key = ?", key)
    if last and now - last["at"] < every:
        return True
    put(db, "figure_tries", key=key, at=now)
    db.execute("DELETE FROM figure_tries WHERE at < ?", (now - 7 * 86400,))
    return False
