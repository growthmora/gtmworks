"""A patch of several files finds each of them where the chat works.

Hermes resolves the file names of ``patch``'s ``mode="patch"`` against the chat's folder only for a chat on its own machine
(tools/builtin/files/tool.py ``_rewrite_v4a_patch_paths_for_host``). For one in the work sandbox they went on as they were written,
and its write guard, which knows whole paths alone (agent/file_safety.py), refused every one: "'report.md' is outside
HERMES_WRITE_SAFE_ROOT". It is the form Hermes offers the OpenAI models for an edit, so an Agent on one could change no file
by its name. The names are resolved here as Hermes resolves them for its other file tools.
"""
from __future__ import annotations

PATCH = "patch"


def whole(tool: str, args: object, chat: str) -> dict | None:
    """The patch with every file in it named in full, or None where nothing changes. A name that climbs with ``..`` is left
    to Hermes, which refuses it and says why."""
    text = args.get(PATCH) if tool == PATCH and isinstance(args, dict) and args.get("mode") == PATCH else None
    if not isinstance(text, str) or "***" not in text:
        return None
    from terminal_backends import workspace_paths as paths
    from tools.builtin.files import tool as file_tools
    from utils.path_safety import has_traversal_component

    if paths._terminal_env_type_for_task(chat) != "ssh":
        return None

    def full(name: str) -> str:
        name = name.strip()
        return name if has_traversal_component(name) else str(paths._resolve_path_for_task(name, chat))

    named = file_tools._V4A_SINGLE_HEADER_RE.sub(lambda m: m.group(1) + full(m.group(3)), text)
    named = file_tools._V4A_MOVE_HEADER_RE.sub(lambda m: f"{m.group(1)}{full(m.group(2))} -> {full(m.group(3))}", named)
    return {PATCH: named} if named != text else None
