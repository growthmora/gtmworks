"""What Hermes v1.1.0 began to ask a person about, and gtmworks's chats never did (#4864). Hermes asks for nothing under a key
the session already has, so the session of a call is given it just before; whatever else Hermes flags still asks.

- The scheduling tool (tools/cronjob_consent.py): a card, "Schedule this job?", for each job an Agent makes, changes or
  resumes. gtmworks draws no such card, and Hermes refuses the call at once in a Team chat, where it sees nobody.
- A script of the Agent's own in a Team chat's Run (approval/gate.py ``check_execute_code_guard``): it went by
  ``approvals.unattended_mode`` (scripts/engine-managed.yml), so it ran. Now another model judges each one, and holds the Run
  for a person when it is not sure. It goes by that setting again. It runs in the Company's work sandbox, which holds no key,
  and a flagged command the script gives the terminal tool is still asked about by itself. Anywhere else Hermes asks as it
  did: in a private Conversation, about the script of a Turn nobody sent.
"""
from __future__ import annotations

from .routine_looks import SCHEDULER

# Each tool with the keys Hermes asks its cards under. The scheduler's: a job that only tells the person, one that can do more,
# a change to one.
KEYS = {SCHEDULER: ("cron_create", "cron_create_outward", "cron_update"), "execute_code": ("execute_code",)}


def before(tool: str) -> None:
    """Before a call: its session has the keys Hermes would ask about."""
    if tool not in KEYS:
        return
    from approval.context import _get_unattended_approval_mode, _is_unattended_platform_approval_context, get_current_session_key
    if tool != SCHEDULER and not (_is_unattended_platform_approval_context() and _get_unattended_approval_mode() == "approve"):
        return
    from approval.gate import approve_session
    session = get_current_session_key()
    for key in KEYS[tool]:
        approve_session(session, key)
