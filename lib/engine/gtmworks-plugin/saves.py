"""An Agent's own saves (#1568, ADR 0046): a Skill it learned, improved or removed, and a note it saved to its memory, each
kept as an act on the Agent's own profile (acts.py), which gtmworks writes into the Activity log under the Agent's name
(lib/agent-acts.mjs). Read from Hermes's own tools as the post_tool_call hook sees them, on every profile and in every
session, the Engine's background review included: run_agent.py starts the review's thread with the profile carried into
it, and agent/background_review.py _run_review_fork runs its fork's calls through the same executor, which emits this hook
for each (agent/tool_executor.py, _publish_sequential_result), under the session the review is of. The tools are
Hermes's, unchanged:

- ``skill_manage`` (tools/skill_manager_tool.py): the advertised call is an operations array, whose answer lists each op it
  applied (tools/skill_manager_batch.py); a delete, and the older flat shape, answer as one op. One act per Skill per call:
  ``learned`` when the call made it, ``removed`` when it deleted it, ``improved`` for any other change (a patch, a rewrite,
  a supporting file written or removed).
- ``memory`` (tools/memory_tool.py): one act per call, naming the store (``memory``, its own notes, or ``user``, what it
  knows of the people it works with), never the note.

Only an answer that says ``success: true`` saved something; a write staged for an approval (``staged``) saved nothing yet.
"""
from __future__ import annotations

import json
import re

from . import acts

SKILL_TOOL = "skill_manage"
MEMORY_TOOL = "memory"
TOOLS = (SKILL_TOOL, MEMORY_TOOL)
CHANGES = {"create", "edit", "patch", "delete", "write_file", "remove_file"}
# Hermes's own rule for a Skill's name (VALID_NAME_RE, at most 64 characters), after the category a call may name it by.
SKILL_NAME = re.compile(r"^(?:[a-z0-9][a-z0-9._-]{0,63}/)?([a-z0-9][a-z0-9._-]{0,63})$")
STORES = ("memory", "user")


def _answer(result):
    if isinstance(result, dict):
        return result
    try:
        answer = json.loads(result) if isinstance(result, str) else None
    except ValueError:
        return None
    return answer if isinstance(answer, dict) else None


def _skill_ops(args: dict, answer: dict) -> list:
    if isinstance(answer.get("results"), list):
        return [(one.get("name"), one.get("action")) for one in answer["results"]
                if isinstance(one, dict) and one.get("success") is not False]
    ops = args.get("operations")
    if isinstance(ops, list):
        return [(one.get("name") or args.get("name"), one.get("action")) for one in ops if isinstance(one, dict)]
    return [(args.get("name"), args.get("action"))]


def found(tool_name: str, args, result) -> list:
    """The saves one call made, as (setting, new): the Skill's name and learned, improved or removed; or the memory
    store and saved. None for a call that saved nothing."""
    answer = _answer(result)
    if tool_name not in TOOLS or not answer or answer.get("success") is not True or answer.get("staged"):
        return []
    args = args if isinstance(args, dict) else {}
    if tool_name == MEMORY_TOOL:
        store = args.get("target") or "memory"
        return [(store, "saved")] if store in STORES else []
    skills: dict = {}
    for name, action in _skill_ops(args, answer):
        if not isinstance(name, str) or action not in CHANGES:
            continue
        named = SKILL_NAME.match(name)
        if not named:
            continue
        name = named.group(1)
        verb = "learned" if action == "create" else "removed" if action == "delete" else "improved"
        held = skills.get(name)
        skills[name] = held if held in ("learned", "removed") else verb
    return list(skills.items())


def keep(tool_name: str, args, result, session_id: str, profile: str) -> int:
    """Each save of the call kept as an act on this profile, naming no person: the Agent did it. Answers how many."""
    saves = found(tool_name, args, result)
    for setting, verb in saves:
        acts.add(tool_name, str(session_id or ""), "", profile, "", setting, new=verb)
    return len(saves)
