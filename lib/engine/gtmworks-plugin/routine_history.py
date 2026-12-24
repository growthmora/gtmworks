"""One Routine's run history, newest first, read to its end a page at a time. The Engine's own answer (web_routers/cron.py
_list_cron_job_runs_sync) joins a job's sessions with the notes of the fires that left none, for its newest hundred runs and no
further; it keeps fifty of those notes a job, so what lies past a full answer is the job's sessions alone."""
from __future__ import annotations

# The most rows the Engine's own answer holds.
FULL = 100


def _at(row: dict) -> float:
    return float(row.get("started_at") or 0)


def _first_before(read, moment: float) -> int:
    """The place in `read(limit, offset)`, the job's sessions newest first, of the first that started before `moment`. Found by
    halves, one row each: a place counted on an earlier page moves with every run since."""
    def later(place: int) -> bool:
        row = read(1, place)
        return bool(row) and _at(row[0]) >= moment
    low, high = -1, 0
    while later(high):
        low, high = high, high * 2 + 1
    while high - low > 1:
        middle = (low + high) // 2
        low, high = (middle, high) if later(middle) else (low, middle)
    return high


def page(newest: list[dict], asked: int, read, limit: int, before: float | None = None, ran=lambda row: True) -> tuple[list[dict], bool]:
    """`limit` runs that started before `before` (all of them when None), and whether any is older. `newest` is the Engine's answer
    of at most `asked` rows; `ran` leaves out what is no run (look_store.ran)."""
    kept = [row for row in newest if (before is None or _at(row) < before) and ran(row)]
    if len(kept) <= limit and len(newest) >= asked:
        floor = _at(newest[-1]) if before is None else min(before, _at(newest[-1]))
        place = _first_before(read, floor)
        while len(kept) <= limit and (rows := read(limit + 1, place)):
            place += len(rows)
            kept += [row for row in ({**one, "is_active": False, "scheduler_owned": False} for one in rows) if ran(row)]
    return kept[:limit], len(kept) > limit
