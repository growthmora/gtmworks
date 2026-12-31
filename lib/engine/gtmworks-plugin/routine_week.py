"""What a profile's Routines did since a time, in one answer (#4510), for "What the agents did this week" on Numbers and for the
Routines an Agent runs now, which every open page's sidebar follows: the profile's jobs as the Engine lists them, and of each one's run history only what that week is worked out from. It was a call
for every Routine of every Agent, each opening the profile's session store and listing its jobs twice, most of them for a
Routine that had not run.

A Routine's history is read only when it can hold a run since then: the Engine stamps a job as each run ends (`last_run_at`),
and its ledger holds a row for every fire from the moment it is claimed (cron/executions.py), one still going or cut off by a
restart included."""
from __future__ import annotations

import json
from datetime import datetime

# The most runs a history is read to, which the caller calls a lower bound (lib/engine/routines.mjs weekRuns).
RUNS = 100
# The most rows of its ledger the Engine gives at once (cron/executions.py list_executions).
LEDGER = 500
KEPT = ("source", "started_at", "is_active", "scheduler_owned", "ended_as")
SAID = ("FAILED ·", "CANCELLED ·", "MISSED ·")
# A fire the Engine refused because another holds the job, as a second Run now during a run (cron/scheduler_provider.py): a
# failed row in the history, and no run.
REFUSED = "FAILED · Fire claim was not acquired"


def _at(stamp) -> float | None:
    try:
        return datetime.fromisoformat(str(stamp)).timestamp()
    except ValueError:
        return None


def ran_since(jobs: list, claims: list, since: int) -> set:
    """The jobs that may have run since: a stamp that cannot be read counts, and so does every job of a ledger given in part."""
    if len(claims) >= LEDGER and (_at(claims[-1].get("claimed_at")) or since) >= since:
        return {job["id"] for job in jobs}
    def new(stamp) -> bool:
        at = _at(stamp)
        return at is None or at >= since
    fired = {claim.get("job_id") for claim in claims if new(claim.get("claimed_at"))}
    return {job["id"] for job in jobs if job["id"] in fired or (job.get("last_run_at") and new(job["last_run_at"]))}


def trimmed(rows: list, since: int) -> dict:
    """A history down to the runs since, and the first before them, which says that no more of that week is missing."""
    kept = []
    for row in rows:
        title = str(row.get("title") or "")
        if title == REFUSED:
            continue
        said = next((one for one in SAID if title.startswith(one)), None)
        kept.append({**{name: row.get(name) for name in KEPT}, "title": said})
        if float(row.get("started_at") or 0) < since and said != "MISSED ·" and row.get("ended_as") != "missed":
            break
    return {"listed": len(rows), "runs": kept}


def going(body) -> bool:
    """Whether the answer names a run that has not ended: how it stands then changes with the clock, and no file says so. `body` is
    the answer or its own JSON text."""
    body = json.loads(body) if isinstance(body, str) else body
    return any(run["is_active"] or run["scheduler_owned"] for one in body["histories"].values() if one for run in one["runs"])


def read(jobs: list, claims: list, history, since: int) -> dict:
    """`history(job)` answers one job's rows, newest first. One that cannot be read is null, so the week says it may show less."""
    histories = {}
    ran = ran_since(jobs, claims, since)
    for job in jobs:
        if job["id"] not in ran:
            histories[job["id"]] = {"listed": 0, "runs": []}
            continue
        try:
            histories[job["id"]] = trimmed(history(job), since)
        except Exception:  # noqa: BLE001 - one Routine's history, never the others'
            histories[job["id"]] = None
    return {"jobs": jobs, "histories": histories}
