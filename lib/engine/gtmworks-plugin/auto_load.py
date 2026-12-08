"""A Routine's run is given the Skills every session auto-loads (#1884): the Company knowledge and the Business lines.

The managed configuration auto-loads both in every session of every profile (scripts/engine-managed.yml,
``skills.auto_load``), and that is the only way they reach a Run (lib/company-knowledge-skill.mjs). The Engine builds a
Routine's run (its ``cron`` platform) with ``skip_context_files`` when the job has no workdir (cron/scheduler.py
``run_job``), and a session that skips context files gets no auto-loaded block (agent/system_prompt.py
``_auto_load_parts``). gtmworks makes every Routine with no workdir, and one cannot be given: the Engine takes a workdir
only when it is a folder on its own disk, and makes it the run's terminal folder, while an Agent's commands run in the
Work sandbox, which has no such folder.

So this section renders, in a ``cron`` session only, the blocks the Engine's own builder makes
(agent/skill_commands.py ``build_auto_load_prompt``), for the session's own profile home, from the same Skill files a
chat or a Card's run reads. In any other session it renders nothing, so no session is given the blocks twice; nor in a
Routine whose job holds a workdir the Engine takes, where the Engine renders them itself. Nothing is written in a job, so
every Routine, an old one included, gets them on its next run.

The Engine renders a plugin's sections in the order of their ids and keeps each one whole or drops it
(hermes_cli/plugins_dispatch.py ``render_system_prompt_sections``): at most ``MAX_SYSTEM_PROMPT_SECTION_CHARS`` for one
section, and ``MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS`` for all of them. The section's id sorts after gtmworks's other
sections, so it never takes the room of the rules. When the blocks do not fit in the room the rules leave, the section
names the auto-loaded Skills and tells the Agent to read each one with ``skill_view`` before it starts, rather than
being dropped.
"""
from __future__ import annotations

import logging
import re
from pathlib import Path

logger = logging.getLogger(__name__)

# "." sorts after "-", so the Engine renders this section after every "gtmworks-…" one (#1884).
SECTION = "gtmworks.auto-load"
CRON = "cron"
# The Engine joins two rendered sections with "\n\n", and counts it (plugins_dispatch.py render_system_prompt_sections).
SEPARATOR = 2
# A Routine's run is the session ``cron_<job id>_<YYYYmmdd>_<HHMMSS>`` when no owner execution names another
# (cron/scheduler.py ``run_job``).
CRON_SESSION = re.compile(r"^cron_(.+)_\d{8}_\d{6}$")


def pointer(names) -> str:
    """What a Routine's run is told when the blocks are too long for the Engine's plugin sections."""
    listed = ", ".join(f'"{name}"' for name in names)
    return ("## Skills of every session\n"
            f"The skills {listed} are auto-loaded for every session of this company, and are too long to be written "
            "here. Before you start, read each of them with skill_view, and follow them in all your work for this "
            "company.")


def _job_id(session_id: str) -> str:
    try:
        from gateway.session_cron import current_execution
        execution = current_execution()
        if execution is not None and execution[1] == session_id:
            return str(execution[2] or "")
    except Exception:  # noqa: BLE001 - read from the session's own id instead
        pass
    found = CRON_SESSION.match(session_id)
    return found.group(1) if found else ""


def _engine_loads_them(session_id: str) -> bool:
    """True when the run's job holds a workdir the Engine takes: it then builds the run with context files, auto-loaded
    Skills included (cron/scheduler.py ``_resolve_job_workdir``, ``skip_context_files=not bool(workdir)``)."""
    job_id = _job_id(session_id)
    if not job_id:
        return False
    try:
        from cron.jobs import get_job
        from cron.scheduler import _resolve_job_workdir
        job = get_job(job_id)
        return bool(job and _resolve_job_workdir(job, job_id))
    except Exception:  # noqa: BLE001 - a job that cannot be read is one with no workdir, gtmworks's own kind
        return False


def _home(profile_name: str):
    """The session's own profile home, as the Engine passes its builder (agent/system_prompt.py ``_agent_home``); None
    reads the home the run is bound to."""
    if not profile_name or profile_name == "default":
        return None
    try:
        from hermes_cli.profiles import get_profile_dir
        return Path(get_profile_dir(profile_name))
    except Exception:  # noqa: BLE001 - a name the Engine cannot resolve reads the home the run is bound to
        return None


def room(before) -> int:
    """The characters this section may hold after ``before``, the (id, text) of each of gtmworks's sections the Engine
    renders ahead of it, counted as the Engine counts them."""
    from hermes_cli.plugins_dispatch import (MAX_SYSTEM_PROMPT_SECTION_CHARS, MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS,
                                             PLUGIN_SECTIONS_END, PLUGIN_SECTIONS_START,
                                             format_system_prompt_section)
    used = len(PLUGIN_SECTIONS_START) + len(PLUGIN_SECTIONS_END) + SEPARATOR
    for index, (section_id, text) in enumerate(before):
        used += len(format_system_prompt_section(section_id, text.strip())) + (SEPARATOR if index else 0)
    framing = len(format_system_prompt_section(SECTION, "")) + (SEPARATOR if before else 0)
    return max(0, min(MAX_SYSTEM_PROMPT_SECTION_CHARS, MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS - used - framing))


def render(info, before) -> str:
    """The section for one new session: the auto-loaded blocks in a Routine's run, nothing elsewhere."""
    if str(info.get("platform") or "") != CRON:
        return ""
    session_id = str(info.get("session_id") or "")
    if _engine_loads_them(session_id):
        return ""
    from agent.skill_commands import build_auto_load_prompt
    text, loaded, _missing = build_auto_load_prompt(task_id=session_id or None,
                                                    home_override=_home(str(info.get("profile_name") or "")))
    text = (text or "").strip()
    if not text:
        return ""
    space = room(before)
    if len(text) <= space:
        return text
    short = pointer(loaded)
    if len(short) <= space:
        return short
    logger.warning("gtmworks: no room for the auto-loaded Skills in a Routine's run (%d characters left)", space)
    return ""
