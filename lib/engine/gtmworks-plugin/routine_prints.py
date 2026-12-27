"""A print of what a Routine runs (#5427, ADR 0100): what an Administrator allowed a Routine to do is allowed to that Routine
as it was, so a change of what it is told, or by whom, ends it until they allow it again.

In the print: its instructions, its Skills' names, its script, where its result goes, and the Routines it starts after. Not in
it: its name, its schedule and its model, which change nothing of what it is asked. A script is held by its own words; the ones
gtmworks writes itself ("Only when something is new", routine_looks.py; the Routines of other Agents it starts after,
routine_after.py) by what a person chose there, for an update of gtmworks may write its file anew and must end nothing.

Read by the gateway at each call (askers.py, whiteboards.py) and by the management listener for the page (dashboard/plugin_api.py),
each inside the profile's scope. gtmworks keeps the print and nothing it was made of.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from . import after_store, look_store, routine_after


def _script(job: dict, name) -> list | None:
    """A script by what it does: gtmworks's own two by the choice behind each, any other by its name and its content."""
    if not name:
        return None
    job_id = str(job.get("id") or "")
    if name == look_store.script_name(job_id):
        row = look_store.get(job_id)
        if row is not None:
            return ["look", row["source"], row["look"]]
    if name == after_store.script_name(job_id):
        row = after_store.get(job_id)
        if row is not None:
            return ["after", *sorted([one["profile"], one["job"]] for one in row["sources"])]
    from hermes_constants import get_hermes_home
    path = Path(str(name)).expanduser()
    path = path if path.is_absolute() else Path(get_hermes_home()) / "scripts" / path
    try:
        return ["file", str(name), hashlib.sha256(path.read_bytes()).hexdigest()]
    except (OSError, ValueError):
        return ["file", str(name), None]


def _names(value) -> list[str]:
    parts = value.split(",") if isinstance(value, str) else value if isinstance(value, (list, tuple)) else []
    return sorted({str(part).strip() for part in parts if str(part).strip()})


def of(job: dict) -> str:
    """The print of a job as the Engine keeps it. A key added here ends every permission there is: it is a change of what a
    person allowed, so tests/plugin-whiteboard-permissions.test.mjs holds one print by its letters."""
    deliver, origin = _names(job.get("deliver")), job.get("origin")
    runs = {
        "prompt": str(job.get("prompt") or ""),
        "skills": _names(job.get("skills") or job.get("skill")),
        "script": _script(job, job.get("script")),
        "script_alone": bool(job.get("no_agent")),
        "interpreter": str(job.get("interpreter") or ""),
        "watches": [_script(job, job.get("monitor_script")), str(job.get("monitor_url") or "")],
        "folder": str(job.get("workdir") or ""),
        "deliver": deliver,
        # "origin" is the chat it was made in, which the job names apart.
        "origin": [str(origin.get(part) or "") for part in ("platform", "chat_id", "thread_id")] if "origin" in deliver and isinstance(origin, dict) else None,
        "failures": _names(job.get("failure_deliver")),
        "after": _names(job.get("context_from")),
    }
    return hashlib.sha256(json.dumps(runs, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def now(job_id: str) -> dict:
    """A Routine as it is in this moment: its print and its name, or neither when it is gone or cannot be read."""
    try:
        from cron.jobs import get_job
        job = get_job(job_id)
        return {"print": of(job), "name": str(job.get("name") or "")[:200]} if job else {}
    except Exception:  # noqa: BLE001 - one that cannot be read is said to be nothing, which gtmworks refuses
        return {}


def running(session: str) -> dict | None:
    """The Routine whose Run this session is, by the Engine's own record of the fire: its id, and the print of what this Run was
    given, which the Engine froze as it began. None for a Run that was given words beside its own (a webhook's event, or a
    person's or an Agent's with "run now"), for nobody allowed those, and where the Engine cannot say. The one sentence gtmworks
    starts a Routine with when those it starts after have finished is its own, and says nothing of anybody's."""
    try:
        from gateway.session_cron import _local_cron_policy, current_execution
        execution = current_execution()
        if execution is None or execution[1] != session:
            return None
        authority = execution[0]
        given = json.loads(_local_cron_policy(authority, authority.sessions[session].source).request_json)
        job = given["cron_job"]
        if given.get("extra_prompt") not in (None, "", routine_after.STARTED) or str(job["id"]) != str(execution[2]):
            return None
        return {"job": str(job["id"]), "print": of(job)}
    except Exception:  # noqa: BLE001 - a Run the Engine cannot name is nobody's
        return None


def listed() -> list[dict]:
    """Every Routine of the profile with its print, for the page an Administrator allows them on."""
    from cron.jobs import list_jobs
    return [{"job": str(job["id"]), "print": of(job)} for job in list_jobs(include_disabled=True)]
