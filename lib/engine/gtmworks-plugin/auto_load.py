"""A Routine's run is given the Skills every session auto-loads (#1884): the Company knowledge and the Business lines.

The managed configuration auto-loads both in every session of every profile (scripts/engine-managed.yml,
``skills.auto_load``), and that is the only way they reach a Run (lib/company-knowledge-skill.mjs). The Engine builds a
Routine's run (its ``cron`` platform) with ``skip_context_files`` when the job has no workdir (cron/scheduler.py
``run_job``), and a session that skips context files gets no auto-loaded block (agent/system_prompt.py
``_auto_load_parts``). gtmworks makes every Routine with no workdir, and one cannot be given: the Engine takes a workdir
only when it is a folder on its own disk, and makes it the run's terminal folder, while an Agent's commands run in the
Work sandbox, which has no such folder.

So these sections render, in a ``cron`` session only, the blocks the Engine's own builder makes
(agent/skill_commands.py ``build_auto_load_prompt``), for the session's own profile home, from the same Skill files a
chat or a Card's run reads. In any other session they render nothing, so no session is given the blocks twice; nor in a
Routine whose job holds a workdir the Engine takes, where the Engine renders them itself. Nothing is written in a job, so
every Routine, an old one included, gets them on its next run.

The Engine renders a plugin's sections in the order of their ids and keeps each one whole or drops it
(hermes_cli/plugins_dispatch.py ``render_system_prompt_sections``): at most ``MAX_SYSTEM_PROMPT_SECTION_CHARS`` for one
section, and ``MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS`` for all of them. So each Skill has a section of its own (#4586):
in one section together, a few lines of Company knowledge left a Routine none of them. The sections' ids sort after
gtmworks's other sections, so a Skill never takes the room of the rules. The Skills that do not fit in the room the rules
leave are named in one last section, which tells the Agent to read each one with ``skill_view`` before it starts, rather
than being dropped.
"""
from __future__ import annotations

import logging
import re
import threading
from pathlib import Path

logger = logging.getLogger(__name__)

# "." sorts after "-", so the Engine renders these sections after every "gtmworks-…" one (#1884), in this order: one for
# each Skill, then the one that names the Skills left out. The install auto-loads three (scripts/engine-managed.yml); a
# Skill past the last section is named with those left out.
SECTIONS = tuple(f"gtmworks.auto-load-{number}" for number in range(1, 9))
CRON = "cron"
# The Engine joins two rendered sections with "\n\n", and counts it (plugins_dispatch.py render_system_prompt_sections).
SEPARATOR = 2
# A Routine's run is the session ``cron_<job id>_<YYYYmmdd>_<HHMMSS>`` when no owner execution names another
# (cron/scheduler.py ``run_job``).
CRON_SESSION = re.compile(r"^cron_(.+)_\d{8}_\d{6}$")


def pointer(names) -> str:
    """What a Routine's run is told of the Skills whose blocks are too long for the Engine's plugin sections."""
    listed = ", ".join(f'"{name}"' for name in names)
    one = len(names) == 1
    return ("## Skills of every session\n"
            f"The {'skill' if one else 'skills'} {listed} {'is' if one else 'are'} auto-loaded for every session of this "
            f"company, and {'is' if one else 'are'} too long to be written here. Before you start, read "
            f"{'it' if one else 'each of them'} with skill_view, and follow {'it' if one else 'them'} in all your work "
            "for this company.")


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


def _fit(before, texts) -> bool:
    """Whether the Engine keeps every one of ``texts``, each in a section of its own after ``before``, the (id, text) of
    each of gtmworks's sections it renders ahead of them, counted as the Engine counts them."""
    from hermes_cli.plugins_dispatch import (MAX_SYSTEM_PROMPT_SECTION_CHARS, MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS,
                                             PLUGIN_SECTIONS_END, PLUGIN_SECTIONS_START,
                                             format_system_prompt_section)
    if len(texts) > len(SECTIONS) or any(len(text) > MAX_SYSTEM_PROMPT_SECTION_CHARS for text in texts):
        return False
    used = len(PLUGIN_SECTIONS_START) + len(PLUGIN_SECTIONS_END) + SEPARATOR
    for index, (section_id, text) in enumerate([*before, *zip(SECTIONS, texts)]):
        used += len(format_system_prompt_section(section_id, text.strip())) + (SEPARATOR if index else 0)
    return used <= MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS


def _blocks(session_id: str, home) -> list:
    """The (name, block) of each auto-loaded Skill, in the configuration's order, each rendered by the Engine's own builder
    from a configuration that names it alone. A Skill the Engine does not find, or one turned off, has none."""
    from agent.skill_commands import build_auto_load_prompt, resolve_auto_load_skills
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override
    # The list is read under the home the builder reads each Skill in (build_auto_load_prompt does the same).
    token = set_hermes_home_override(str(home)) if home is not None else None
    try:
        names = resolve_auto_load_skills()
    finally:
        if token is not None:
            reset_hermes_home_override(token)
    blocks = []
    for name in names:
        text, loaded, _missing = build_auto_load_prompt(task_id=session_id or None, home_override=home,
                                                        user_config={"skills": {"auto_load": [name]}})
        if (text or "").strip():
            blocks.append((loaded[0] if loaded else name, text.strip()))
    return blocks


def _texts(info, before) -> list:
    """The text of each section for one new session: the auto-loaded blocks in a Routine's run, nothing elsewhere."""
    if str(info.get("platform") or "") != CRON:
        return []
    session_id = str(info.get("session_id") or "")
    if _engine_loads_them(session_id):
        return []
    blocks = _blocks(session_id, _home(str(info.get("profile_name") or "")))
    held = []
    for block in blocks:
        if _fit(before, [text for _name, text in [*held, block]]):
            held.append(block)
    # The names of those left out need room too: the last Skill held gives way to them until they have it.
    while True:
        texts = [text for _name, text in held]
        left = [block[0] for block in blocks if block not in held]
        if left:
            texts.append(pointer(left))
        if _fit(before, texts):
            return texts
        if not held:
            logger.warning("gtmworks: no room for the auto-loaded Skills in a Routine's run")
            return []
        held.pop()


# The texts of the session being rendered, with the session they are for. The Engine renders one session's sections one
# after another on one thread, the first of these first, so the Skills are read once and every section is cut from the same
# read; a session whose first section failed is given none of another's.
_now = threading.local()


def render(index: int, info, before) -> str:
    """The section ``SECTIONS[index]`` for one new session, or nothing."""
    session = (str(info.get("profile_name") or ""), str(info.get("session_id") or ""))
    if index == 0:
        _now.held = (session, [])
        _now.held = (session, _texts(info, before))
    held_for, texts = getattr(_now, "held", (None, []))
    return texts[index] if held_for == session and index < len(texts) else ""
