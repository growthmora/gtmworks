"""What gtmworks's plugin keeps of a Routine that starts after other Agents' Routines (#5424, ADR 0099), in its own Agent's
profile (``plugin-data/gtmworks/data.db``, ADR 0039): which Routines it waits for, what became of each day, and the last run of
each source that went well. Hermes keeps the Routines, their schedules, their runs and their answers.

Every function works on the profile whose scope is entered. The gateway writes (routine_after.py) and the management listener
reads (dashboard/plugin_api.py), so this module needs nothing of either.
"""
from __future__ import annotations

import contextlib
import json
import time

# A run of the day by what it is: ``full`` has every source, ``part`` ran at the latest time and was told what was missing,
# ``asked`` is one a person or an event asked for, and ``slept`` a fire that woke nobody, as the day's run was there already.
FULL, PART, ASKED, SLEPT = "full", "part", "asked", "slept"
# The most times a day's full run is started: once, and once more when it failed.
MOST_STARTS = 2
KEPT_FOR = 60 * 86400
FIELDS = ("n", "job", "day", "kind", "run", "at", "answered", "missing")


def script_name(job: str) -> str:
    """The one file of a profile's ``scripts/`` folder this Routine's gate runs, named by the Routine."""
    return f"gtmworks-after-{job}.py"


@contextlib.contextmanager
def _db():
    from . import store
    db = store.opened()
    try:
        db.execute("CREATE TABLE IF NOT EXISTS routine_after (job TEXT PRIMARY KEY, sources TEXT NOT NULL, set_at REAL NOT NULL)")
        # `run` is the Run of Hermes's ledger, none while a start waits for its Run; `answered`, when its model first answered.
        db.execute("CREATE TABLE IF NOT EXISTS routine_after_runs (n INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, "
                   "day TEXT NOT NULL, kind TEXT NOT NULL, run TEXT, at REAL NOT NULL, answered REAL, missing TEXT NOT NULL DEFAULT '[]')")
        # Hermes's ledger keeps a profile's last thousand fires, every Routine's together, so a good run is remembered here.
        db.execute("CREATE TABLE IF NOT EXISTS routine_after_good (profile TEXT NOT NULL, job TEXT NOT NULL, run TEXT NOT NULL, "
                   "began REAL NOT NULL, ended REAL, PRIMARY KEY (profile, job))")
        yield db
    finally:
        db.close()


@contextlib.contextmanager
def _alone():
    """One change no other opener's comes between, whether it reads first or not."""
    with _db() as db:
        db.commit()
        db.execute("BEGIN IMMEDIATE")
        try:
            yield db
        except BaseException:
            db.rollback()
            raise
        db.commit()


def _runs(db, where: str, values: tuple) -> list[dict]:
    return [{**row, "missing": json.loads(row["missing"])} for row in
            (dict(zip(FIELDS, one)) for one in db.execute(f"SELECT {', '.join(FIELDS)} FROM routine_after_runs WHERE {where} ORDER BY n", values))]


def _add(db, job: str, day: str, kind: str, run: str | None, at: float, missing=()) -> dict:
    db.execute("DELETE FROM routine_after_runs WHERE at < ?", (at - KEPT_FOR,))
    n = db.execute("INSERT INTO routine_after_runs (job, day, kind, run, at, missing) VALUES (?, ?, ?, ?, ?, ?)",
                   (job, day, kind, run, at, json.dumps(list(missing), ensure_ascii=False))).lastrowid
    return _runs(db, "n = ?", (n,))[0]


def listed() -> list[dict]:
    with _db() as db:
        return [{"job": job, "sources": json.loads(sources), "set_at": at}
                for job, sources, at in db.execute("SELECT job, sources, set_at FROM routine_after ORDER BY job")]


def get(job: str) -> dict | None:
    return next((row for row in listed() if row["job"] == job), None)


def keep(job: str, sources: list[dict]) -> None:
    """The choice made, or changed. What became of today stays: a day holds one full run whatever is chosen in it."""
    with _alone() as db:
        db.execute("INSERT OR REPLACE INTO routine_after (job, sources, set_at) VALUES (?, ?, ?)",
                   (job, json.dumps(sources, ensure_ascii=False), time.time()))


def forget(job: str) -> None:
    with _alone() as db:
        db.execute("DELETE FROM routine_after WHERE job = ?", (job,))


def of_day(job: str, day: str) -> list[dict]:
    with _db() as db:
        return _runs(db, "job = ? AND day = ?", (job, day))


def waiting(job: str) -> dict | None:
    """The run that was claimed and has no Run yet, whatever day it is of."""
    with _db() as db:
        return next(iter(reversed(_runs(db, "job = ? AND kind IN (?, ?) AND run IS NULL", (job, FULL, PART)))), None)


def newest(job: str) -> tuple[dict | None, dict | None]:
    """The Routine's last fire, and its last that woke its Agent."""
    with _db() as db:
        fires = _runs(db, "job = ? AND run IS NOT NULL", (job,))
    return (fires[-1] if fires else None), next((one for one in reversed(fires) if one["kind"] != SLEPT), None)


def slept(job: str) -> set[str]:
    with _db() as db:
        return {row["run"] for row in _runs(db, "job = ? AND kind = ?", (job, SLEPT))}


def _chosen(db, choice: dict) -> bool:
    """Whether the choice a start was decided by is still the Routine's: it may be taken off or changed in between."""
    return db.execute("SELECT 1 FROM routine_after WHERE job = ? AND set_at = ?", (choice["job"], choice["set_at"])).fetchone() is not None


def claim(choice: dict, day: str, at: float, fulls: int) -> dict | None:
    """The day's full run claimed before it is started, when the day holds `fulls` of them and no more; None when another
    came first, or when `choice` (a row of `listed`) is not the Routine's any more."""
    job = choice["job"]
    with _alone() as db:
        if not _chosen(db, choice) or len(_runs(db, "job = ? AND day = ? AND kind = ?", (job, day, FULL))) != fulls or fulls >= MOST_STARTS:
            return None
        return _add(db, job, day, FULL, None, at)


def claim_part(choice: dict, day: str, at: float, missing: list[str]) -> dict | None:
    """The day's run at its latest time claimed before it is started, when Hermes let that time pass; None when the day has
    a run of its own, or when `choice` is not the Routine's any more."""
    job = choice["job"]
    with _alone() as db:
        if not _chosen(db, choice) or _runs(db, "job = ? AND day = ? AND kind IN (?, ?)", (job, day, FULL, PART)):
            return None
        return _add(db, job, day, PART, None, at, missing)


def release(n: int) -> None:
    """A claim whose Run was not asked for after all."""
    with _alone() as db:
        db.execute("DELETE FROM routine_after_runs WHERE n = ? AND run IS NULL", (n,))


def bind(n: int, run: str) -> None:
    with _alone() as db:
        db.execute("UPDATE routine_after_runs SET run = ? WHERE n = ? AND run IS NULL", (run, n))


def asked(job: str, day: str, run: str | None, at: float) -> None:
    with _alone() as db:
        if run is None or not _runs(db, "job = ? AND run = ?", (job, run)):
            _add(db, job, day, ASKED, run, at)


def take(job: str, day: str, run: str, at: float, *, whole: bool, missing: list[str], failed, started: bool, early: bool) -> dict:
    """What this fire is for its day, settled once: two fires of one minute, or the gate asked twice for one Run, find the
    day's full run taken. `failed(row)` says whether an earlier full run did not finish; `started`, that gtmworks asked for
    this fire, which never stands for the run at the latest time; `early`, that this time is still to come."""
    with _alone() as db:
        mine = _runs(db, "job = ? AND run = ?", (job, run))
        if mine:
            return mine[0]
        rows = _runs(db, "job = ? AND day = ?", (job, day))
        waits = next((row for row in reversed(rows) if row["kind"] in (FULL, PART) and row["run"] is None), None)
        if waits:
            # What was missing when it was claimed may have come since. A full run claimed for Routines that were replaced
            # since is no full run of the new ones: it is the run at the latest time, or none while that is still to come.
            if whole:
                kind = FULL
            elif waits["kind"] == FULL and (early or any(row["kind"] in (FULL, PART) and row["run"] for row in rows)):
                kind = SLEPT
            else:
                kind = PART
            now_missing = missing if kind == PART else []
            db.execute("UPDATE routine_after_runs SET run = ?, kind = ?, missing = ? WHERE n = ?",
                       (run, kind, json.dumps(now_missing, ensure_ascii=False), waits["n"]))
            return {**waits, "run": run, "kind": kind, "missing": now_missing}
        fulls = [row for row in rows if row["kind"] == FULL]
        if fulls:
            kind = FULL if len(fulls) < MOST_STARTS and failed(fulls[-1]) else SLEPT
        elif whole:
            kind = FULL
        else:
            kind = SLEPT if started or any(row["kind"] == PART for row in rows) else PART
        return _add(db, job, day, kind, run, at, missing if kind == PART else ())


def answered(job: str, run: str) -> None:
    """The model of this Run answered: from here on it may have done something."""
    with _alone() as db:
        db.execute("UPDATE routine_after_runs SET answered = ? WHERE job = ? AND run = ? AND answered IS NULL", (time.time(), job, run))


def good(profile: str, job: str) -> dict | None:
    with _db() as db:
        row = db.execute("SELECT run, began, ended FROM routine_after_good WHERE profile = ? AND job = ?", (profile, job)).fetchone()
    return {"id": row[0], "began": row[1], "ended": row[2]} if row else None


def keep_good(profile: str, job: str, run: str, began: float, ended: float | None) -> None:
    with _alone() as db:
        db.execute("INSERT INTO routine_after_good VALUES (?, ?, ?, ?, ?) ON CONFLICT (profile, job) DO UPDATE SET run = excluded.run, "
                   "began = excluded.began, ended = excluded.ended WHERE excluded.began > began", (profile, job, run, began, ended))
