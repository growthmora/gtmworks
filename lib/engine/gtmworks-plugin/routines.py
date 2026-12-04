"""A Routine put on another Agent of the team by the main Agent (#1352): one cron job of that Agent's own profile, made by
the Engine's own code for a named profile, the one its cron route runs when Settings › Recurring tasks adds a task
(POST /api/cron/jobs?profile=, hermes_cli/web_server_cron.py ``_create_cron_job_sync``, lib/engine/routines.mjs
createRoutine). Hermes keeps the job; gtmworks keeps no copy of it.

Hermes's own scheduling tool acts on the caller's profile only (tools/cronjob_tools.py), so the main Agent could only
schedule another Agent's work on itself. This names the profile instead. The job is made as Settings makes one: its name,
its text, a five-field schedule, the zone it is read in when one is named, and delivery ``local``, so its result is kept
with the Routine, where Settings shows its last result, and reaches no chat until an Administrator turns on "Send the
result to the team chat" on it. What it leans on is listed in docs/engine-probes/team-routine.md.
"""
from __future__ import annotations

import re

# What Settings sends (lib/engine/routines.mjs): a five-field cron expression of plain numbers, an IANA zone name, a name
# of 200 characters at most and a text of 4000.
SCHEDULE = re.compile(r"^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$")
ZONE = re.compile(r"^[A-Za-z_+-]{1,40}(/[A-Za-z0-9_+-]{1,40}){0,2}$")
NAME_LIMIT = 200
PROMPT_LIMIT = 4000
# Where the result goes: the Engine's own `local`, as a task added in Settings starts.
DELIVER = "local"


class Refused(Exception):
    """The Engine would not make the job; its words, kept short, reach the Agent's reply."""


def create(profile: str, name: str, prompt: str, schedule: str, timezone: str | None = None) -> dict:
    """One job made on the named profile by the Engine's own create path, answered as the Engine keeps it."""
    from hermes_cli.web_models import CronJobCreate
    from hermes_cli.web_server_cron import _create_cron_job_sync
    body = CronJobCreate(name=name, prompt=prompt, schedule=schedule, deliver=DELIVER,
                         **({"timezone": timezone} if timezone else {}))
    try:
        job = _create_cron_job_sync(body, profile)
    except Exception as exc:  # noqa: BLE001 - the route's HTTPException, or anything the Engine raised
        detail = getattr(exc, "detail", None)
        raise Refused(str(detail if isinstance(detail, str) else type(exc).__name__)[:200]) from exc
    if not isinstance(job, dict) or not isinstance(job.get("id"), str) or job.get("profile", profile) != profile:
        raise Refused("the Engine answered without the job")
    return job
