"""A Routine put on another Agent of the team by the main Agent (#1352): one cron job of that Agent's own profile, made by
the Engine's own code for a named profile, the one its cron route runs when Settings › Recurring tasks adds a task
(POST /api/cron/jobs?profile=, hermes_cli/web_server_cron.py ``_create_cron_job_sync``, lib/engine/routines.mjs
createRoutine). Hermes keeps the job; gtmworks keeps no copy of it.

Hermes's own scheduling tool acts on the caller's profile only (tools/cronjob_tools.py), so the main Agent could only
schedule another Agent's work on itself. This names the profile instead. The job is made as Settings makes one: its name,
its text, a five-field schedule, the zone it is read in when one is named, and delivery ``local``, so its result is kept
with the Routine, where Settings shows its last result, and reaches no chat until an Administrator turns on "Send the
result to the team chat" on it. What it leans on is listed in docs/engine-probes/team-routine.md.

It also reads every job of a named profile, paused and finished ones included, for the main Agent's read-team tool
(#1886): through the Engine's own repair-free peek of that profile's store, never the read that saves a legacy file.
"""
from __future__ import annotations

import re

# What Settings sends (lib/engine/routines.mjs): a five-field cron expression of plain numbers, an IANA zone name, a name
# of 200 characters at most and a text of 4000.
SCHEDULE = re.compile(r"^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$")
ZONE = re.compile(r"^[A-Za-z_+-]{1,40}(/[A-Za-z0-9_+-]{1,40}){0,2}$")
NAME_LIMIT = 200
PROMPT_LIMIT = 4000
# Where the result goes: the Engine's own `local`, as a task added in Settings starts, or the job's own profile's Bot Chat,
# the Agent's team chat (cron/scheduler_delivery.py parse_bot_chat_deliver_token), as Settings' switch writes it.
DELIVER = "local"
TEAM_CHAT = "bot-chat"
# What looks like a secret, as the database's public.secret_like refuses it for a Routine Settings adds
# (check_routine_change) and for one this tool adds (record_main_agent_routine), and lib/secret-text.mjs for a form.
# tests/secret-text.test.mjs keeps the three lists equal, so a name the Activity log would refuse is never scheduled.
SECRET_CASE_SENSITIVE = [
    r"sk-[A-Za-z0-9_-]{20,}",
    r"(gtmw_agt_|gtmw_run_|agt_)[A-Za-z0-9_-]{16,}",
    r"gh[pousr]_[A-Za-z0-9]{30,}",
    r"github_pat_[A-Za-z0-9_]{20,}",
    r"xox[abprs]-[A-Za-z0-9-]{10,}",
    r"AKIA[0-9A-Z]{16}",
    r"AIza[0-9A-Za-z_-]{35}",
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
]
SECRET_CASE_INSENSITIVE = [
    r"""(password|passwd|pwd|passphrase|secret|api[ _-]?key|access[ _-]?key|access[ _-]?token|auth[ _-]?token|refresh[ _-]?token|client[ _-]?secret|private[ _-]?key|token)["']?\s*[:=]\s*("[^"]+"|'[^']+'|["']?[^\s"'][^\s]{3,})""",
    # A user and password inside an address (postgresql://user:password@host), each part bounded so a long run of letters
    # with no `://` costs a look of the same length from each one, not a read of the rest from each (#2019).
    r"[a-z][a-z0-9+.-]{0,31}://[^\s/:@]{1,128}:[^\s/@]{1,128}@",
    r"bearer\s+[A-Za-z0-9._~+/-]{20,}",
    r"""(\u0643\u0644\u0645[\u0629\u0647] (\u0627\u0644\u0633\u0631|\u0627\u0644\u0645\u0631\u0648\u0631)|\u0628\u0627\u0633\u0648+\u0631\u062f)["']?\s*[:=]\s*("[^"]+"|'[^']+'|["']?[^\s"'][^\s]{3,})""",
    # #1926: a password written in a sentence: a password word (English or Arabic), then within about 40 characters on the
    # same line ":", "=", "is" or «هو»/«هي», then a first word of six or more characters (a final full stop or comma left
    # out) that holds a digit or one of @#$%&*_! in its first 64 (a bound, so a long word costs no more). A password of
    # letters only, written this way, still passes.
    r"(^|[^a-z])(passwords?|passcodes?|pwd|pass|\u0628\u0627\u0633\u0648+\u0631\u062f|\u0643\u0644\u0645[\u0629\u0647] (\u0627\u0644\u0633\u0631|\u0627\u0644\u0645\u0631\u0648\u0631)|\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631[\u064a\u0649])([^a-z\r\n][^\r\n:=]{0,40})?([ \t]*[:=]|[ \t](is|\u0647\u0648|\u0647\u064a)[ \t])[ \t]*(?=[^\s]{5,63}[^\s.,])[^\s]{0,63}[0-9@#$%&*_!]",
]
_SECRETS = ([re.compile(one) for one in SECRET_CASE_SENSITIVE]
            + [re.compile(one, re.IGNORECASE) for one in SECRET_CASE_INSENSITIVE])


def secret_like(text: str) -> bool:
    return any(pattern.search(text) for pattern in _SECRETS)


class Refused(Exception):
    """The Engine would not make the job; its words, kept short, reach the Agent's reply."""


def listed(profile: str) -> list[dict]:
    """Every job the named profile holds, the paused and finished ones included, read through the Engine's own store for
    that profile without its repair-on-read write: ``list_jobs`` wraps a bare-list ``jobs.json`` (a legacy store) and saves
    it, so this uses the Engine's own repair-free peek and its own normalisation instead. Reads, and writes nothing
    (#1886)."""
    from hermes_cli.web_server_cron import _cron_profile_home, _cron_store_scope
    _name, home = _cron_profile_home(profile)
    with _cron_store_scope(home) as scoped:
        jobs = scoped._peek_jobs_unlocked()
        if jobs is None:
            raise RuntimeError("the profile's jobs store could not be read")
        return [scoped._normalize_job_record(job) for job in jobs if isinstance(job, dict)]


# When a Routine made for a webhook runs by itself: never within anyone's work. Hermes makes no job without a time, and one an
# event starts keeps its own time for later (cron/jobs.py ``claim_job_for_fire``, a manual fire), so it is there for the next
# (docs/engine-probes/webhook-power.md, W11). lib/engine/routines.mjs shows it as one its webhook starts.
ON_EVENT = "2126-01-01T00:00:00"


def create(profile: str, name: str, prompt: str, schedule: str, timezone: str | None = None, deliver: str = DELIVER,
           skills: list[str] | None = None, tools: list[str] | None = None) -> dict:
    """One job made on the named profile by the Engine's own create path, answered as the Engine keeps it. ``tools``: the only
    ones its runs have; none named is every one a Routine's run has."""
    from hermes_cli.web_models import CronJobCreate
    from hermes_cli.web_server_cron import _create_cron_job_sync
    if deliver not in (DELIVER, TEAM_CHAT):
        raise Refused("no such delivery")
    body = CronJobCreate(name=name, prompt=prompt, schedule=schedule, deliver=deliver,
                         **({"timezone": timezone} if timezone else {}), **({"skills": skills} if skills else {}),
                         **({"enabled_toolsets": tools} if tools else {}))
    try:
        job = _create_cron_job_sync(body, profile)
    except Exception as exc:  # noqa: BLE001 - the route's HTTPException, or anything the Engine raised
        detail = getattr(exc, "detail", None)
        raise Refused(str(detail if isinstance(detail, str) else type(exc).__name__)[:200]) from exc
    if not isinstance(job, dict) or not isinstance(job.get("id"), str) or job.get("profile", profile) != profile:
        raise Refused("the Engine answered without the job")
    return job


def change(profile: str, job: str, updates: dict) -> None:
    """One job of the named profile changed by the Engine's own update path, as Settings changes one."""
    from hermes_cli.web_models import CronJobUpdate
    from hermes_cli.web_routers.cron import _update_cron_job_sync
    try:
        _update_cron_job_sync(job, CronJobUpdate(updates=updates), profile)
    except Exception as exc:  # noqa: BLE001 - the route's HTTPException, or anything the Engine raised
        detail = getattr(exc, "detail", None)
        raise Refused(str(detail if isinstance(detail, str) else type(exc).__name__)[:200]) from exc


def remove(profile: str, job: str) -> None:
    """One job of the named profile deleted by the Engine's own delete path; one that is gone already is no fault."""
    from hermes_cli.web_routers.cron import _delete_cron_job_sync
    try:
        _delete_cron_job_sync(job, profile)
    except Exception as exc:  # noqa: BLE001 - as `change`
        if getattr(exc, "status_code", None) == 404:
            return
        detail = getattr(exc, "detail", None)
        raise Refused(str(detail if isinstance(detail, str) else type(exc).__name__)[:200]) from exc
