"""A Skill that holds a name gtmworks reserves for a shared Skill, renamed so the shared one loads (#2983, vault decision 0192).

A Company's locked shared Skills (lib/shared-skills.mjs lockedSkills: `company-knowledge`, `business-lines`,
`task-drafts`) live in the Company's shared space, which every profile reads as an external Skills folder. A profile's
own Skill of the same name wins over the shared one in every session (docs/engine-probes/locked-skills.md question 6),
while the Engine's Skills list shows the shared one, so only the profile's own folder tells. An Agent could take such a
name before a release reserved it, and an Administrator could install a hub Skill under it, on a profile or in the space.

`rename(target, names)` renames each of the profile's own Skills that holds one of `names`, by its folder or by the
`name:` its SKILL.md gives (the Engine finds a Skill by either, tools/skill_manager_tool.py _find_skill), to
`<name>-own`, or `<name>-own-2` and on when that is taken: no Skill and no folder already there is ever written over. The
folder moves whole, every file kept byte for byte but the one `name:` line of its front matter. Its lock is taken off:
the lock record (skills/.usage.json, tools/skill_usage.py) gets the new name unlocked, beside the rest of the old record;
the reserved name's own record stays as it was, since it now names the shared Skill, so a lock an Administrator took off
there stays off. A hub Skill stops being tracked by the hub (skills/.hub/lock.json), or the hub's next update would write
it back under the reserved name. Answers [{"from", "to"}] for each Skill renamed; a profile holding none is unchanged, so
a second start renames nothing.

For a Company's shared space the caller names only a Skill gtmworks did not write (lib/shared-skills.mjs `owns`): the
space's own folder is where gtmworks's shared Skills live. Read and written under the scope the Engine's own Skills routes
use (hermes_cli.web_server_profiles._profile_scope), not the home-only `_config_profile_scope` hub.py and skill_locks.py
read under (#3158): the Skills folder and each Skill's mutation lock come from tools.skill_manager_tool `_skills_dir()`,
which answers that module's `SKILLS_DIR` whenever a request has retargeted it, and the Skills routes retarget it for their
request. Under `_profile_scope` it is this profile's, held under the Engine's lock for the rename, so a rename on a profile
at the start never reads the shared space a write beside it has in scope. Only a Company's or an Agent's profile, or a
Company's shared space, is asked, and only a reserved name is renamed."""
from __future__ import annotations

import json
import logging
import os
import re
import tempfile

# A Company's main Agent, an Agent, or a Company's shared space.
TARGET = re.compile(r"^(co|ag|cs)-[0-9a-f]{32}$")
# The names gtmworks reserves for its locked shared Skills (lib/shared-skills.mjs lockedSkills); nothing else is renamed.
RESERVED = ("company-knowledge", "business-lines", "task-drafts")
# How many `-own-<n>` names are tried before giving up: a profile never holds that many.
TRIES = 100
# A front matter's fences and lines, with either line end: the SKILL.md is rewritten byte for byte but its name.
logger = logging.getLogger(__name__)
SUPPORT = frozenset({"references", "templates", "assets", "scripts"})
_FRONT = re.compile(r"\A(﻿?---[^\n]*\n)(.*?)(\r?\n---[ \t]*\r?(?:\n|\Z))", re.S)
_NAME = re.compile(r"^name:[^\r\n]*", re.M)


def _engine():
    """The Engine's own profile scope (the one its Skills routes use, which retargets the Skills folder too), Skills
    folder, Skill locks and hub record."""
    import types
    from hermes_cli.web_server_profiles import _profile_scope
    from tools import skill_usage
    from tools.skill_manager_tool import _skill_mutation_locks, _skills_dir
    from tools.skills_hub import HubLockFile
    return types.SimpleNamespace(scope=_profile_scope, root=_skills_dir, locks=_skill_mutation_locks,
                                 usage_file=skill_usage._usage_file, usage_lock=skill_usage._usage_file_lock,
                                 hub=HubLockFile)


def _front_name(skill_md) -> str | None:
    try:
        text = skill_md.read_text(encoding="utf-8-sig", errors="replace")[:4000]
    except OSError:
        return None
    front = _FRONT.match(text)
    if not front:
        return None
    line = _NAME.search(front.group(2))
    if not line:
        return None
    return _yaml_scalar(line.group(0)[5:])


def _yaml_scalar(raw: str) -> str | None:
    """A front matter's plain value as YAML reads it (the Engine parses its front matter as YAML): a quoted value without
    its quotes, a plain one without a trailing ` # comment`."""
    value = raw.strip()
    if value[:1] in ("'", '"'):
        end = value.find(value[0], 1)
        return value[1:end] if end > 1 else None
    return re.sub(r"\s+#.*$", "", value).strip() or None


def _own_skills(root) -> list:
    """Each Skill folder of the profile's own Skills, with the name its SKILL.md gives; the Engine's own record folders
    (`.hub`, `.archive`, `.locks`) are not Skills."""
    found = []
    if not root.is_dir():
        return found
    for skill_md in root.rglob("SKILL.md"):
        parts = skill_md.relative_to(root).parts
        if any(part.startswith(".") for part in parts):
            continue
        # An example SKILL.md inside a Skill's own support folder (references/, templates/, assets/, scripts/) is part of
        # that Skill, not a Skill the Engine finds (agent/skill_utils.py is_excluded_skill_path).
        if any(parts[at] in SUPPORT and (root.joinpath(*parts[:at]) / "SKILL.md").is_file() for at in range(1, len(parts) - 1)):
            continue
        found.append((skill_md.parent, _front_name(skill_md)))
    return found


def _free(name: str, skills, parent) -> str:
    taken = {folder.name for folder, _ in skills} | {front for _, front in skills if front}
    for n in range(1, TRIES + 1):
        candidate = f"{name}-own" if n == 1 else f"{name}-own-{n}"
        if candidate not in taken and not (parent / candidate).exists():
            return candidate
    raise RuntimeError(f"no free name for {name}")


def _renamed_text(text: str, new: str) -> str:
    """The SKILL.md with its front matter's `name:` line, and only that, naming the new name."""
    front = _FRONT.match(text)
    if not front:
        return text
    head = front.group(2)
    head = _NAME.sub(f"name: {new}", head, count=1) if _NAME.search(head) else f"name: {new}\n{head}"
    return text[:front.start(2)] + head + text[front.end(2):]


def _replace(path, data: bytes) -> None:
    """`path` holding `data`, written beside it first and then moved over it, so a write that fails leaves it whole. The
    file written first has a name of its own (never one a Skill's own files could hold), so nothing beside it is overwritten."""
    fd, name = tempfile.mkstemp(dir=path.parent, prefix="." + path.name + ".", suffix=".gtmworks")
    tmp = path.with_name(os.path.basename(name))
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
        if path.exists():
            os.chmod(tmp, path.stat().st_mode & 0o7777)
        os.replace(tmp, path)
    finally:
        if tmp.is_file():
            tmp.unlink()


def _unlock(engine, old: str, new: str) -> None:
    path = engine.usage_file()
    with engine.usage_lock():
        data = json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else {}
        if not isinstance(data, dict):
            raise RuntimeError("the profile's lock record is not a map")
        record = data.get(old) if isinstance(data.get(old), dict) else {}
        data[new] = {**record, "locked": False}
        tmp = path.with_suffix(".json.gtmworks")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(path)


def _move(engine, name: str, folder, front, skills) -> str:
    """One Skill moved off `name` to the first free `<name>-own`, put back whole if any step stops part way."""
    new = _free(name, skills, folder.parent)
    # The Engine keys a Skill's lock record and its hub record by the Skill's name, its front matter's when it has one,
    # else its folder's.
    known = list(dict.fromkeys(key for key in (front, folder.name) if key))
    with engine.locks([folder.name, new]):
        destination = folder.parent / new
        if destination.exists():
            raise RuntimeError(f"{new} appeared while renaming {name}")
        folder.rename(destination)
        skill_md = destination / "SKILL.md"
        original = skill_md.read_bytes()
        try:
            _replace(skill_md, _renamed_text(original.decode("utf-8"), new).encode("utf-8"))
            _unlock(engine, known[0], new)
            hub = engine.hub()
            for key in known:
                if hub.get_installed(key):
                    hub.record_uninstall(key)
        except BaseException:
            # A rename that stops part way is put back: the SKILL.md as it was, byte for byte, in the folder it was in,
            # so the next start finds it under the reserved name and renames it once, records included. A record
            # already written under the new name is written again then.
            if skill_md.read_bytes() != original:
                _replace(skill_md, original)
            destination.rename(folder)
            raise
    return new


def rename(target: str, names, *, engine=None) -> dict:
    """{"renamed": [{"from", "to"}], "unfinished": [name]}: each Skill renamed, and each reserved name a Skill still holds
    because its rename stopped and was put back, for the next start. One Skill that cannot be renamed never loses the
    renames done beside it."""
    if not isinstance(target, str) or not TARGET.match(target):
        raise ValueError("target must be a Company's or an Agent's profile, or a Company's shared space")
    if not isinstance(names, list) or not names or any(name not in RESERVED for name in names):
        raise ValueError("names must be names gtmworks reserves for its shared Skills")
    engine = engine or _engine()
    done, unfinished = [], []
    with engine.scope(target):
        root = engine.root()
        for name in dict.fromkeys(names):
            skills = _own_skills(root)
            held = [(folder, front) for folder, front in skills if folder.name == name or front == name]
            for folder, front in held:
                try:
                    new = _move(engine, name, folder, front, skills)
                except Exception as error:  # noqa: BLE001 - one Skill's failure is reported, the others go on
                    logger.warning("gtmworks: %s on %s not renamed: %s", name, target, error)
                    if name not in unfinished:
                        unfinished.append(name)
                    continue
                done.append({"from": name, "to": new})
                skills = _own_skills(root)
    return {"renamed": done, "unfinished": unfinished}
