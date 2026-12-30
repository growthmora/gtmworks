"""A patch of several files, and a file read by its name, are found where the chat works.

Hermes resolves the file names of ``patch``'s ``mode="patch"`` against the chat's folder only for a chat on its own machine
(tools/builtin/files/tool.py ``_rewrite_v4a_patch_paths_for_host``). For one in the work sandbox they went on as they were written,
and its write guard, which knows whole paths alone (agent/file_safety.py), refused every one: "'report.md' is outside
HERMES_WRITE_SAFE_ROOT". It is the form Hermes offers the OpenAI models for an edit, so an Agent on one could change no file
by its name. The names are resolved here as Hermes resolves them for its other file tools.

``read_file`` is the same. For a chat on its own machine Hermes reads the whole path it worked out; for one in the work
sandbox it sends the name as written, which the sandbox reads from the folder of the one terminal an Agent and its sub-agents
share. After a sub-agent's ``cd`` its parent was told "File not found" of a file it had just written, until its next command.

A write refused for a Skill's own file says how that file is changed. Stock Hermes lets ``patch`` and ``write_file`` edit it;
here they write under /work alone (ADR 0018), and Hermes's refusal told the model to unset a variable it cannot.
"""
from __future__ import annotations

import json
import re

PATCH, READ = "patch", "read_file"
TOOLS = (PATCH, READ)
WRITES = (PATCH, "write_file")
REFUSED = re.compile(r"denied: '([^']+)' is outside HERMES_WRITE_SAFE_ROOT")


def whole(tool: str, args: object, chat: str) -> dict | None:
    """The arguments with every file in them named in full, or None where nothing changes. A patch's name that climbs with
    ``..`` is left to Hermes, which refuses it and says why."""
    if tool not in TOOLS or not isinstance(args, dict):
        return None
    key = PATCH if tool == PATCH else "path"
    text = args.get(key)
    if not isinstance(text, str) or not text.strip():
        return None
    if tool == PATCH and (args.get("mode") != PATCH or "***" not in text):
        return None
    if tool == READ and text.strip().startswith(("/", "~")):
        return None
    from terminal_backends import workspace_paths as paths
    from tools.builtin.files import tool as file_tools
    from utils.path_safety import has_traversal_component

    if paths._terminal_env_type_for_task(chat) != "ssh":
        return None
    if tool == READ:
        return {key: str(paths._resolve_path_for_task(text, chat))}

    def full(name: str) -> str:
        name = name.strip()
        return name if has_traversal_component(name) else str(paths._resolve_path_for_task(name, chat))

    named = file_tools._V4A_SINGLE_HEADER_RE.sub(lambda m: m.group(1) + full(m.group(3)), text)
    named = file_tools._V4A_MOVE_HEADER_RE.sub(lambda m: f"{m.group(1)}{full(m.group(2))} -> {full(m.group(3))}", named)
    return {key: named} if named != text else None


def skill_refused(result: object, profile: str) -> str | None:
    """The answer to a write refused for a file of the Agent's own Skills, saying what does write it; None for any other."""
    try:
        said = json.loads(result)
        path = REFUSED.search(said["error"])[1]
    except (TypeError, ValueError, KeyError):
        return None
    if f"/profiles/{profile}/skills/" not in path:
        return None
    said["error"] = (f"Write denied: '{path}' is a Skill's file, which {PATCH} and write_file cannot write here. Change it with "
                     "skill_manage: an operation with the Skill's name and the action 'patch' (old_string, new_string, and "
                     "file_path for a file other than SKILL.md) or 'write_file' (file_path, file_content).")
    return json.dumps(said, ensure_ascii=False)
