"""``read_file`` on a folder lists it, as the tool says it does.

Hermes lists a folder only when it is on the Engine's own disk (tools/builtin/files/tool.py
``_denied_or_directory_listing``): over ``ssh`` the Agent was told "not a regular file". Here the folder is listed in the
sandbox, by the Agent's own user, so it holds what its own ``ls -la`` would, in Hermes's own rows. Hermes's refusal of a
protected path comes before this and stays.
"""
from __future__ import annotations

import base64
import json
import shlex

SECONDS = 20
REFUSED = "not a regular file"
KINDS = {"d": "dir", "f": "file", "l": "link"}


def script(folder: str) -> str:
    """Prints each entry as three NUL-ended fields (kind, size and time; name; where a link leads), or nothing for what is
    no folder the Agent may list."""
    at = shlex.quote(folder)
    return (f"[ -d {at} ] && [ -r {at} ] && [ -x {at} ] && {{ echo listed; find -H {at} -mindepth 1 -maxdepth 1 "
            f"-printf '%y\\t%s\\t%TY-%Tm-%Td %TH:%TM\\0%f\\0%l\\0' | base64 -w0; }}")


def entries(said: str) -> list[dict] | None:
    """What ``script`` printed, as Hermes's ``_dir_entry`` gives each, in Hermes's order; None when nothing was listed."""
    head, _, coded = said.strip().partition("\n")
    if head != "listed":
        return None
    fields = base64.b64decode(coded).decode("utf-8", "replace").split("\0")
    found = []
    for told, name, target in zip(fields[0::3], fields[1::3], fields[2::3]):
        kind, size, mtime = told.split("\t")
        item = {"name": name, "type": KINDS.get(kind, "other"), "size": int(size), "mtime": mtime}
        if kind == "l":
            item["target"] = target
        found.append(item)
    return sorted(found, key=lambda one: (one["type"] != "dir", one["name"]))


def listed(args, result, task_id: str) -> str | None:
    """The folder's listing in place of the refusal to read it, or None to leave the answer as Hermes gave it."""
    path = args.get("path") if isinstance(args, dict) else None
    answer = json.loads(result) if isinstance(result, str) else result
    if not isinstance(path, str) or not isinstance(answer, dict) or REFUSED not in str(answer.get("error") or ""):
        return None
    from terminal_backends.workspace_paths import _resolve_path_for_task
    from terminal_backends.lifecycle import get_active_env
    from tools.builtin.files.models import DIR_LISTING_MAX_ENTRIES, _dir_row
    from tools.builtin.files.tool import _get_max_read_chars
    from tools.builtin.files.tracking import is_programmatic_read
    env = get_active_env(task_id or "default")
    if env is None:
        return None
    folder = str(_resolve_path_for_task(path, task_id or "default"))
    told = env.execute(script(folder), timeout=SECONDS)
    items = entries(str(told.get("output") or "")) if told.get("returncode") == 0 else None
    if items is None:
        return None
    # As Hermes's own ``directory_listing``: a cell gets every entry, the model's table keeps to the read budget.
    cell = is_programmatic_read()
    most = None if cell else _get_max_read_chars()
    dirs = sum(1 for one in items if one["type"] == "dir")
    rows = [f"{folder}: {len(items)} entries ({dirs} dirs, {len(items) - dirs} other). size  mtime  name"]
    used, shown = len(rows[0]), items[:DIR_LISTING_MAX_ENTRIES]
    for at, item in enumerate(shown):
        row = _dir_row(item)
        used += 1 + len(row)
        if most is not None and used > most:
            shown = shown[:at]
            break
        rows.append(row)
    answer = {"path": folder, "is_directory": True, "total_entries": len(items), "content": "\n".join(rows)}
    if len(items) > len(shown):
        answer["truncated"] = True
        answer["hint"] = (f"Showing {len(shown)} of {len(items)} entries. Use search_files with target='files' and a glob "
                          "to narrow it.")
    if cell:
        answer["entries"] = shown
    return json.dumps(answer, ensure_ascii=False)
