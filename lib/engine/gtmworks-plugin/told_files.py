"""The files Hermes tells an Agent to open are there when it opens them.

Hermes keeps a Skill's scripts and templates, the whole of a long command's output, of a long web page and of a sub-agent's
long answer on the Engine's own disk, and tells the Agent where: "Run scripts/clean.py in the skill directory
/opt/data/profiles/…", "Full output saved to … — page it with read_file instead of re-running the command". Every tool an
Agent opens a file with runs in the Work sandbox, which holds none of that: over the ``ssh`` backend Hermes counts on its
file sync, and an install keeps that off, as it carries a profile's sign-ins into the sandbox and an Agent's edits back onto
the Engine (scripts/engine-managed.yml ``terminal.ssh_sync_files``, #393). So no Skill with a script could be used, and an
Agent sent to a file for the rest of its answer found nothing.

Here the one file or Skill folder a tool call names is copied into the sandbox just before the call runs, at the very path
Hermes gave, whichever way the Agent learned it: from a tool's answer, from a Skill a person called by its name, or from
earlier in the chat. The sandbox's image leads /opt/data/profiles to a folder of its own work disk (sandbox/Dockerfile), and
``~/.hermes/cache`` is where Hermes says a page or a sub-agent's answer is. A Routine run by hand names the whole of its
long output under the profile's own ``cron/output`` (tools/cronjob_tools.py ``_latest_job_output_excerpt``), at the same path.

- Only what Hermes shows an Agent anyway: a folder that holds a SKILL.md in the profile's own Skills or the Company's shared
  ones, a file of a folder of ``CACHES`` of the profile's own home, and the saved output of a run of its own Routines.
  Never a link, a sign-in, a memory or a setting, whatever a call names.
- One way. Nothing comes back: a Skill is changed with ``skill_manage``, and the next copy takes the place of the last.
- A copy that is there and the same is not sent again. A Skill that cannot be copied leaves the call as it was.
- A Skill the Engine no longer holds, deleted by its Agent or a person, has its copy taken away by the next call that names
  it, so the call finds nothing there, as on the Engine. What the Agent made beside it stays.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import os
import re
import shlex
import tarfile
import time
from pathlib import Path

from . import library
from .generated import _deadline, _left, _run

logger = logging.getLogger(__name__)
# Where the sandbox keeps the copies, under its user's home: what /opt/data/profiles there leads to, and Hermes's own words
# for the cache of a remote sandbox (tools/credential_files.py to_agent_visible_cache_path).
PROFILES, SHOWN = "profiles", "cache"
# The folders Hermes names a file of to an Agent, and what makes a file there: the rest of an answer
# (tools/environments/base_output.py, tools/code_execution_tool.py, tools/web_tools_truncate.py,
# tools/delegate_tool_results.py, tools/tool_result_storage.py), what an App answered that is no text
# (tools/mcp/handlers.py), and the whole list of what is on the Screen (tools/computer_use/tool.py).
CACHES = ("terminal-output", "exec", "web", "delegation", "spillover", "pruned", "images", "audio", "videos", "documents",
          "computer_use")
LIMIT = 50 * 1024 * 1024
MOST = 2000
# What ends a path in a command, a script or an argument.
PART = r"[^\s'\"`;|&<>()$*?\[\]{}\\,:]+"
HOMES = r"(?:~|\$HOME|\$\{HOME\}|/home/pn)"
# What a Skill holds (tools/skill_manager_tool.py ALLOWED_SUBDIRS): all that is sent of a plugin that is itself a Skill, as
# its folder also holds the plugin's code and settings.
HELD = ("references", "templates", "scripts", "assets")


def _words(args) -> str:
    """Every text of a call's arguments, whichever tool it is."""
    if isinstance(args, str):
        return args
    if isinstance(args, dict):
        args = list(args.values())
    return "\n".join(_words(one) for one in args) if isinstance(args, (list, tuple)) else ""


def _skill(root: Path, below: str) -> Path | None:
    """The Skill a path under a Skills folder is in: the first folder on its way that holds a SKILL.md."""
    at = root
    for part in below.split("/"):
        if part in ("", ".", ".."):
            return None
        at = at / part
        if at.is_symlink() or not at.is_dir():
            return None
        if (at / "SKILL.md").is_file():
            return at
    return None


def _brought(plugins: Path, below: str) -> Path | None:
    """The Skill a path under a profile's plugins folder is in: a folder inside a plugin that holds a SKILL.md, or else the
    plugin's own folder, which v1.1.0 also lets a plugin register as one (hermes_cli/plugins_content.py register_skill)."""
    name, _, rest = below.partition("/")
    plugin = plugins / name
    if name in ("", ".", "..") or plugin.is_symlink():
        return None
    if rest and (skill := _skill(plugin, rest)):
        return skill
    return plugin if (plugin / "SKILL.md").is_file() else None


def _own(folder: Path) -> bool:
    """A plugin's own folder, ``profiles/<name>/plugins/<plugin>``, or one category deeper."""
    return any(len(folder.parents) > up + 2 and folder.parents[up].name == "plugins" and folder.parents[up + 2].name == "profiles"
               for up in (0, 1))


def named(args, home: str, shared=()) -> list[tuple[Path | None, str]]:
    """What a call's arguments name of the Engine's: each file or Skill folder, with its place under the sandbox's
    ``~/.hermes``, or with None where the Engine holds no Skill there. `shared` is the Company's shared Skills folders."""
    text = _words(args)
    home = Path(home)
    if f"{home.parent}/" not in text and "/.hermes/cache/" not in text:
        return []
    found: dict[str, Path | None] = {}
    # Its own Skills, those a plugin of Hermes's catalogue brought it (in that plugin's folder), and the Company's.
    for root in (home / "skills", home / "plugins", *(Path(one) for one in shared)):
        # A shared folder is another profile's Skills folder, as this one is its own.
        if root != home / "plugins" and (root.name != "skills" or root.parent.parent != home.parent):
            continue
        for match in re.finditer(rf"{re.escape(str(root))}/({PART})", text):
            below = match[1].rstrip(".")
            if skill := (_brought if root == home / "plugins" else _skill)(root, below):
                found[f"{PROFILES}/{skill.relative_to(home.parent)}"] = skill
            # A plugin also holds what is no Skill (its plugin.json): only a path that is no longer there is one that is gone.
            elif not {"", ".", ".."} & set(below.split("/")) and (root != home / "plugins" or not (root / below).exists()):
                found[f"{PROFILES}/{root.relative_to(home.parent)}/{below}"] = None
    kinds = "|".join(map(re.escape, CACHES))
    for start, place in ((re.escape(str(home)), f"{PROFILES}/{home.name}/cache"), (rf"{HOMES}/\.hermes", SHOWN)):
        # `live/<delegation>/` holds what each sub-agent does as it does it (tools/delegation_live_log.py).
        for match in re.finditer(rf"{start}/cache/({kinds})/((?:live/\w+/)?[\w.-]+)", text):
            for name in (match[2], match[2].rstrip(".")):
                file = home / "cache" / match[1] / name
                if file.is_file() and not any(one.is_symlink() for one in (file, *file.parents[:2])):
                    found[f"{place}/{match[1]}/{name}"] = file
                    break
    # A run's saved output is read as one of CACHES is: by the Agent whose Routine it is, under its own home only.
    for match in re.finditer(rf"{re.escape(str(home))}/cron/output/(\w+/[\w-]+\.md)", text):
        file = home / "cron" / "output" / match[1]
        if file.is_file() and not any(one.is_symlink() for one in (file, *file.parents[:3])):
            found[f"{PROFILES}/{home.name}/cron/output/{match[1]}"] = file
    return [(source, place) for place, source in found.items()]


def _files(source: Path) -> list[tuple[Path, str]]:
    """A Skill's own files, by their names in it: no link, and nothing a tool made beside them."""
    files = []
    plugin = _own(source)
    for folder, folders, names in os.walk(source):
        top = plugin and Path(folder) == source
        folders[:] = sorted(one for one in folders if one not in (".git", "__pycache__") and not (Path(folder) / one).is_symlink()
                            and (not top or one in HELD))
        for name in ([one for one in names if one == "SKILL.md"] if top else sorted(names)):
            path = Path(folder) / name
            if path.is_file() and not path.is_symlink():
                files.append((path, str(path.relative_to(source))))
    return files


def _state(source: Path) -> tuple[str, list[tuple[Path, str]]] | None:
    """The mark that tells this state of a Skill folder or a file, and its files; None when it is too large to send."""
    files = _files(source) if source.is_dir() else [(source, source.name)]
    seen = [(name, stat.st_size, stat.st_mtime_ns, stat.st_mode) for path, name in files if (stat := path.stat())]
    if len(seen) > MOST or sum(size for _name, size, *_rest in seen) > LIMIT:
        return None
    return hashlib.sha256(repr(seen).encode()).hexdigest(), files


def _tar(files: list[tuple[Path, str]]) -> bytes:
    tar = io.BytesIO()
    with tarfile.open(fileobj=tar, mode="w") as archive:
        for path, name in files:
            archive.add(path, arcname=name, recursive=False)
    return tar.getvalue()


# A file comes whole or not at all. An Agent may work in a Skill's folder and leave there what it made, so a changed Skill
# takes the place of the files of the last copy and of nothing else. The files of CACHES and of a Routine's runs go when nobody has asked for them for
# a week, as Hermes's own do on the Engine. The mark holds the state of the copy, and then its files.
COPY = """
at="$HOME/.hermes/"{place}; mark="$HOME/.hermes/.copied/"{place}
[ -e "$at" ] && [ "$(head -n 1 "$mark" 2>/dev/null)" = {seen} ] && touch "$mark" && {{ printf '{said}done\n'; exit 0; }}
[ -n {asking} ] && {{ printf '{said}changed\n'; exit 0; }}
set -e
umask 077
mkdir -p "$(dirname "$at")" "$(dirname "$mark")"
(cd "$HOME/.hermes/.copied" && find . -type f \\( -path '*cache/*' -o -path '*/cron/output/*' \\) -mmin +10080 | while IFS= read -r old; do rm -f "./$old" "../$old"; done)
new=$(mktemp -d "$(dirname "$at")/.copy.XXXXXX")
trap 'rm -rf "$new"' EXIT
tar -x -f - -C "$new" --no-same-owner
files=$(cd "$new" && find . -type f)
if [ {folder} = yes ]; then
  mkdir -p "$at"
  [ ! -f "$mark" ] || tail -n +2 "$mark" | while IFS= read -r old; do rm -f "$at/$old"; done
  cp -a "$new/." "$at/"
else mv -f -T "$new/$(basename "$at")" "$at"; fi
printf '%s\n' {seen} "$files" > "$mark"
printf '{said}done\n'
"""


# A Skill that is gone: the files of its copy go, found by its mark, which is at the Skill's own folder, the path named or
# one above it. A folder left empty goes too.
GONE = """
at={place}
while :; do
  case "$at" in */skills/*|*/plugins/*) ;; *) break;; esac
  mark="$HOME/.hermes/.copied/$at"
  if [ -f "$mark" ]; then
    tail -n +2 "$mark" | while IFS= read -r old; do rm -f "$HOME/.hermes/$at/$old"; done
    find "$HOME/.hermes/$at" -depth -name __pycache__ -exec rm -rf {{}} + 2>/dev/null
    find "$HOME/.hermes/$at" -depth -type d -empty -delete 2>/dev/null
    rm -f "$mark"; break
  fi
  at=${{at%/*}}
done
printf '{said}done\n'
"""


def _script(place: str, seen: str, folder: bool, asking: bool) -> str:
    return COPY.format(place=shlex.quote(place), seen=shlex.quote(seen), folder="yes" if folder else "no",
                       asking="1" if asking else "''", said=library.MARK)


async def _copy(profile: str, wanted: list[tuple[Path | None, str]], end: float) -> None:
    command = await library._dial(profile, timeout=_left(end))
    for source, place in wanted:
        if source is None:
            async with asyncio.timeout(_left(end)):
                await library._run(command, GONE.format(place=shlex.quote(place), said=library.MARK), timeout=_left(end))
            continue
        state = _state(source)
        if state is None:
            continue
        seen, files = state
        async with asyncio.timeout(_left(end)):
            if await library._run(command, _script(place, seen, source.is_dir(), True), timeout=_left(end)) == "done":
                continue

            async def chunks(whole=_tar(files)):
                for at in range(0, len(whole), 64 * 1024):
                    yield whole[at:at + 64 * 1024]
            await library._run(command, _script(place, seen, source.is_dir(), False), chunks(), timeout=_left(end))


def brought(args, home: str, profile: str) -> None:
    """The Engine's files this call names, brought to where the call will look for them. Hermes blocks a call whose hook
    outlives its deadline, so the copy stays under it."""
    text = _words(args)
    if "/.hermes/cache/" not in text and f"{Path(home).parent}/" not in text:
        return
    from agent.skill_utils import get_external_skills_dirs
    if wanted := named(args, home, get_external_skills_dirs()):
        end = time.monotonic() + _deadline()
        _run(lambda: _copy(profile, wanted, end))
