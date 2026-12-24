"""A Routine an Agent makes is made as it was before Hermes v1.1.0 (#4864), which added two things to its scheduling tool
that no chat of gtmworks can carry (tools/cronjob_consent.py):

- a card, "Schedule this job?", for each job an Agent makes, changes or resumes. gtmworks draws no such card, and Hermes
  refuses the call at once in a Team chat, where it sees nobody. Hermes asks for none in a session whose keys are approved,
  so the session of the call gives them here, for this tool alone: a flagged command still asks;
- a job made with no tools named runs with those that only read, without the Agent's Apps, files or Skills. It gets every
  tool a Routine's run has (scripts/engine-managed.yml ``platform_toolsets.cron``) again as soon as it is made. A list the
  Agent named is its own choice and stays.
"""
from __future__ import annotations

import json

from .routine_looks import SCHEDULER

# The keys Hermes asks its three cards under: a job that only tells the person, one that can do more, a change to one.
CARDS = ("cron_create", "cron_create_outward", "cron_update")


def asked_for(tool: str) -> None:
    """Before a call of the scheduling tool: its session needs no card for it."""
    if tool != SCHEDULER:
        return
    from approval.context import get_current_session_key
    from approval.gate import approve_session
    session = get_current_session_key()
    for card in CARDS:
        approve_session(session, card)


def made_whole(tool: str, args, result) -> None:
    """After a job was made: the tools Hermes chose because none were named are taken off it, so its runs have them all."""
    if tool != SCHEDULER or not isinstance(args, dict) or str(args.get("action") or "").strip().lower() != "create":
        return
    said = json.loads(result) if isinstance(result, str) else result
    if not isinstance(said, dict) or said.get("success") is not True or not said.get("job_id"):
        return
    from cron.jobs import get_job, update_job
    from cron.jobs_normalize import TOOLSETS_DEFAULTED
    if (get_job(said["job_id"]) or {}).get(TOOLSETS_DEFAULTED):
        update_job(said["job_id"], {"enabled_toolsets": None})
