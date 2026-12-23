"""What gtmworks's plugin keeps of a Routine that runs only when something is new (#4204), in its Agent's own profile
(``plugin-data/gtmworks/data.db``, ADR 0039): what it looks at, what was seen, when it last looked and how many wake-ups
that saved. Hermes keeps the Routine itself, whose ``script`` names the file `script_name` gives (routine_looks.py).

Every function works on the profile whose scope is entered. The gateway writes (routine_looks.py) and the management
listener reads (dashboard/plugin_api.py), so this module needs nothing of either.
"""
from __future__ import annotations

import json
import re
import sqlite3
import time

NAME = "gtmworks"
JOB = re.compile(r"^[0-9a-f]{6,64}$")
FIELDS = ("job", "source", "look", "set_at", "seen", "pending", "pending_run", "looked_at", "outcome", "saved", "ran_at", "ran", "told", "before")


# How long a Run that did not finish is remembered as such.
ENDS_FOR = 90 * 86400


def script_name(job: str) -> str:
    """The one file of a profile's ``scripts/`` folder a Routine's look runs, named by the Routine."""
    return f"gtmworks-look-{job}.py"


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    # `pending` is what is seen once the Run `pending_run` starts; `ran` is the last Run that did. `told` is the last one that
    # was told of something new, and `before` what was seen before it, for when it did not finish.
    db.execute("CREATE TABLE IF NOT EXISTS routine_looks (job TEXT PRIMARY KEY, source TEXT NOT NULL, look TEXT NOT NULL, "
               "set_at REAL NOT NULL, seen TEXT NOT NULL, pending TEXT, pending_run TEXT, looked_at REAL, outcome TEXT, "
               "saved INTEGER NOT NULL DEFAULT 0, ran_at REAL, ran TEXT, told TEXT, before TEXT)")
    had = {column[1] for column in db.execute("PRAGMA table_info(routine_looks)")}
    for name in ("told", "before"):
        if name not in had:
            try:
                db.execute(f"ALTER TABLE routine_looks ADD COLUMN {name} TEXT")
            except sqlite3.OperationalError as error:  # the other of the two processes added it first
                if "duplicate column" not in str(error):
                    raise
    db.execute("CREATE TABLE IF NOT EXISTS routine_ends (run TEXT PRIMARY KEY, ended_as TEXT NOT NULL, kept_at REAL NOT NULL)")
    return db


def _write(statement: str, values: tuple | dict) -> int:
    db = _db()
    try:
        with db:
            return db.execute(statement, values).rowcount
    finally:
        db.close()


def _read(where: str = "", values: tuple = ()) -> list[dict]:
    db = _db()
    try:
        rows = [dict(zip(FIELDS, row)) for row in db.execute(f"SELECT {', '.join(FIELDS)} FROM routine_looks {where}", values)]
    finally:
        db.close()
    return [{**row, **{name: json.loads(row[name]) if row[name] else None for name in ("look", "seen", "pending", "before")}} for row in rows]


def get(job: str) -> dict | None:
    return next(iter(_read("WHERE job = ?", (job,))), None)


def jobs() -> list[str]:
    return [row["job"] for row in _read()]


def keep(job: str, source: str, look: dict, seen: dict) -> None:
    """A look turned on, or changed: it starts from `seen`, and what the one before it counted is gone with it."""
    _write("INSERT OR REPLACE INTO routine_looks (job, source, look, set_at, seen) VALUES (?, ?, ?, ?, ?)",
           (job, source, json.dumps(look, ensure_ascii=False), time.time(), json.dumps(seen)))


def forget(job: str) -> None:
    _write("DELETE FROM routine_looks WHERE job = ?", (job,))


def looked(row: dict, outcome: str, pending: dict | None = None, run: str | None = None) -> None:
    """One look's end: ``nothing`` (a wake-up saved), ``new``, ``failed`` or ``asked`` (nothing new, run by a person).
    What it saw waits in `pending` until the Run `run` starts. A look changed meanwhile is not this one's."""
    _write("UPDATE routine_looks SET looked_at = ?, outcome = ?, pending = ?, pending_run = ?, saved = saved + ? "
           "WHERE job = ? AND set_at = ?",
           (time.time(), outcome, json.dumps(pending) if pending else None, run, 1 if outcome == "nothing" else 0, row["job"], row["set_at"]))


def began(job: str, run: str) -> bool:
    """The Routine's Run started: what its look saw is seen from here on, unless this Run does not finish (`base`)."""
    own = "CASE WHEN pending IS NOT NULL AND (pending_run = :run OR pending_run IS NULL) THEN"
    return _write(f"UPDATE routine_looks SET before = {own} seen ELSE before END, told = {own} :run ELSE told END, "
                  f"seen = {own} pending ELSE seen END, pending = NULL, pending_run = NULL, ran_at = :at, ran = :run "
                  "WHERE job = :job AND ran IS NOT :run", {"run": run, "at": time.time(), "job": job}) > 0


def base(row: dict, ended_as) -> tuple[dict, bool]:
    """What a look counts as seen, and whether it goes back to before the last Run that was told of something new. A Run
    that failed or was cut off after its model first answered may have left what it was told undone, so that is told once
    more. The Run told it again starts with it seen (`seen` is kept as it is), so each record is told twice at most, whatever
    becomes of that Run. One a person stopped was told, and so was one Hermes's ledger (`ended_as(run)`) forgot."""
    if row["before"] is not None and row["told"] and ended_as(row["told"]) in ("failed", "unknown"):
        return row["before"], True
    return row["seen"], False


def listed(ended_as=lambda run: None) -> list[dict]:
    """Each look as the Routine's row shows it, with how the last Run it woke ended (`ended_as(run)`, of Hermes's own
    ledger; None for one still going or forgotten there)."""
    return [{"job": row["job"], "source": row["source"], "kind": row["look"]["kind"], "name": row["look"]["name"],
             "filter": row["look"]["filter"], "where": row["look"]["where"], "looked_at": row["looked_at"],
             "outcome": row["outcome"], "saved": row["saved"], "ran_at": row["ran_at"],
             "ran_as": ended_as(row["ran"]) if row["ran"] else None} for row in _read("ORDER BY job")]


def keep_ends(ends: dict) -> None:
    """How the profile's Runs that did not finish ended (`ends`, by the Run), kept after Hermes's own ledger forgets them. It
    keeps a profile's last thousand fires, every Routine's together, and a look each minute fills that in a night: a Run that
    failed would read as any that finished."""
    db, now = _db(), time.time()
    try:
        with db:
            db.executemany("INSERT OR IGNORE INTO routine_ends (run, ended_as, kept_at) VALUES (?, ?, ?)", [(run, said, now) for run, said in ends.items()])
            db.execute("DELETE FROM routine_ends WHERE kept_at < ?", (now - ENDS_FOR,))
    finally:
        db.close()


def ended_as(run: str) -> str | None:
    db = _db()
    try:
        row = db.execute("SELECT ended_as FROM routine_ends WHERE run = ?", (run,)).fetchone()
    finally:
        db.close()
    return row[0] if row else None


def runs(rows: list[dict], sessions: list[dict], limit: int) -> list[dict]:
    """A Routine's run history without the looks that woke nobody. Hermes lists one row for every fire of a job: for a
    fire its script stopped, an empty session or, once that is gone, the fire's own note (``cron_output:``). `rows` is
    that list, `sessions` the job's sessions alone, which reach further back than a list crowded by looks."""
    def ran(row: dict) -> bool:
        if str(row.get("id") or "").startswith("cron_output:"):
            return str(row.get("title") or "").startswith(("FAILED ·", "CANCELLED ·", "MISSED ·"))
        return bool(row.get("message_count")) or row.get("scheduler_owned") is True

    kept = [row for row in rows if ran(row)]
    known = {row.get("id") for row in rows}
    kept += [{**row, "is_active": False, "scheduler_owned": False} for row in sessions if row.get("id") not in known and row.get("message_count")]
    return sorted(kept, key=lambda row: float(row.get("started_at") or 0), reverse=True)[:limit]
