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

#3126: each rename is written on the profile's own record (`skills/.gtmworks-renames.json`, beside the Engine's lock
record, ADR 0039) before its first step, and its steps run with the one that takes the folder off the reserved name last,
every step before it safe to repeat (the lock record, the hub's record, the name line). An Engine that stops between two
steps leaves the next start to finish the rename from that record; no stop after the move leaves the hub tracking the
reserved name. A rename done is answered at every start until the worker says it wrote its Activity log line
(`acknowledge`, the `/reserved-skills/logged` route), so a lost answer, a stopped worker or a failed log call still logs
it once.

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
import threading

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
        # The whole file: the Engine bounds a SKILL.md's size, not its front matter's, so its end can be anywhere in it.
        text = skill_md.read_text(encoding="utf-8-sig", errors="replace")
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
    """The new name's lock record unlocked, beside the rest of the old name's record; safe to write again."""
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


def _untrack(engine, keys) -> None:
    """The hub's record of the Skill under each of its keys dropped; safe to drop again."""
    hub = engine.hub()
    for key in keys:
        if hub.get_installed(key):
            hub.record_uninstall(key)


def _rename_text(skill_md, new: str) -> None:
    """The SKILL.md's front matter naming `new`, the rest byte for byte; writing it again changes nothing."""
    original = skill_md.read_bytes()
    renamed = _renamed_text(original.decode("utf-8"), new).encode("utf-8")
    if renamed != original:
        _replace(skill_md, renamed)


def _move_folder(origin, destination) -> None:
    origin.rename(destination)


# #3126: each rename is written down on the Engine side, in the profile's own Skills folder beside the Engine's lock record
# (ADR 0039), before its first step, so an Engine that stops between two steps, or whose answer is lost, leaves the next
# start able to finish it and the worker able to log it. A rename stays written until the worker says it logged it.
JOURNAL = ".gtmworks-renames.json"
# The record is read, changed and written whole: one reader or writer at a time, so two calls that overlap never write over
# each other's rows.
_RECORD = threading.Lock()


def _journal(root) -> list:
    path = root / JOURNAL
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = data.get("renames") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        raise RuntimeError("the profile's rename record is not a list")
    return [row for row in rows if isinstance(row, dict) and row.get("from") in RESERVED and isinstance(row.get("to"), str)
            and isinstance(row.get("origin"), str) and isinstance(row.get("keys"), list) and row["keys"]]


def _record(root, rows) -> None:
    """The profile's rename record holding `rows`, written whole, or removed when none is left."""
    path = root / JOURNAL
    if rows:
        _replace(path, json.dumps({"renames": rows}, ensure_ascii=False, indent=2).encode("utf-8"))
    elif path.exists():
        path.unlink()


def _finish(engine, root, row, skills, save) -> bool:
    """The rename `row` records, taken from wherever an earlier start stopped. Its steps are ordered so the one that takes
    the Skill off the reserved name, the folder's move, comes last, and every step before it is safe to repeat: the lock
    record, then the hub's record, then the name in its SKILL.md. False when the Skill is gone, renamed by no one."""
    origin = root / row["origin"]
    destination = origin.parent / row["to"]
    with engine.locks([origin.name, row["to"]]):
        if not (origin / "SKILL.md").is_file():
            # The move is the last step, so a Skill no longer at its origin was moved, when the new name holds it, or is
            # gone. A Skill still at its origin is not renamed, whatever another Skill on the new name says.
            return (destination / "SKILL.md").is_file() and _front_name(destination / "SKILL.md") == row["to"]
        if destination.exists():
            # The new name was taken since the rename was written down: the next free one, never written over.
            row["to"] = _free(row["from"], [s for s in skills if s[0] != origin], origin.parent)
            destination = origin.parent / row["to"]
            save()
        _unlock(engine, row["keys"][0], row["to"])
        _untrack(engine, row["keys"])
        skill_md = origin / "SKILL.md"
        before = skill_md.read_bytes()
        _rename_text(skill_md, row["to"])
        try:
            _move_folder(origin, destination)
        except Exception:
            # A move that fails leaves the Skill's text as it was before this start: the next start finishes the rename.
            if skill_md.read_bytes() != before:
                _replace(skill_md, before)
            raise
    return True


def _answer(rows, unfinished) -> dict:
    return {"renamed": [{"from": row["from"], "to": row["to"]} for row in rows if row.get("done")],
            "unfinished": list(dict.fromkeys(unfinished))}


def rename(target: str, names, *, engine=None) -> dict:
    """{"renamed": [{"from", "to"}], "unfinished": [name]}: each Skill renamed and not yet logged (this start's, and an
    earlier start's the worker has not said it logged), and each reserved name a Skill still holds because its rename
    stopped, for the next start. A rename an earlier start stopped part way is finished first. One Skill that cannot be
    renamed never loses the renames done beside it."""
    _check(target)
    if not isinstance(names, list) or not names or any(name not in RESERVED for name in names):
        raise ValueError("names must be names gtmworks reserves for its shared Skills")
    engine = engine or _engine()
    unfinished = []
    with _RECORD, engine.scope(target):
        root = engine.root()
        rows = _journal(root)

        def attempt(row) -> None:
            # A name another recorded rename goes to is taken too, so a new name picked here is never one of theirs.
            taken = _own_skills(root) + [((root / other["origin"]).parent / other["to"], other["to"]) for other in rows if other is not row]
            try:
                finished = _finish(engine, root, row, taken, lambda: _record(root, rows))
            except Exception as error:  # noqa: BLE001 - one Skill's failure is reported, the others go on
                logger.warning("gtmworks: %s on %s not renamed: %s", row["from"], target, error)
                unfinished.append(row["from"])
                return
            if finished:
                row["done"] = True
            else:
                rows.remove(row)
            _record(root, rows)

        for row in [row for row in rows if not row.get("done")]:
            attempt(row)
        for name in dict.fromkeys(names):
            skills = _own_skills(root)
            waiting = {root / row["origin"] for row in rows if not row.get("done")}
            held = [(folder, front) for folder, front in skills if (folder.name == name or front == name) and folder not in waiting]
            for folder, front in held:
                # The Engine keys a Skill's lock record and its hub record by the Skill's name, its front matter's when it
                # has one, else its folder's.
                keys = list(dict.fromkeys(key for key in (front, folder.name) if key))
                taken = skills + [(folder.parent / row["to"], row["to"]) for row in rows]
                row = {"from": name, "to": _free(name, taken, folder.parent), "origin": folder.relative_to(root).as_posix(),
                       "keys": keys}
                rows.append(row)
                _record(root, rows)
                attempt(row)
                skills = _own_skills(root)
    return _answer(rows, unfinished)


def kept(target: str, *, engine=None) -> dict:
    """The renames the profile's record keeps, read only: those done and not yet logged, and the reserved names of those
    an earlier start stopped part way. A Company's shared space is renamed only for a Skill gtmworks did not write, so its
    worker reads here what an earlier start renamed and did not log."""
    _check(target)
    engine = engine or _engine()
    with _RECORD, engine.scope(target):
        rows = _journal(engine.root())
    return _answer(rows, [row["from"] for row in rows if not row.get("done")])


def acknowledge(target: str, renamed, *, engine=None) -> int:
    """The renames the worker logged taken off the profile's record, so no later start answers them again. Answers how
    many were taken off; one not on the record, or not done, is left as it is."""
    _check(target)
    if not isinstance(renamed, list):
        raise ValueError("renamed must be a list of renames")
    logged = {(row.get("from"), row.get("to")) for row in renamed if isinstance(row, dict)}
    engine = engine or _engine()
    with _RECORD, engine.scope(target):
        root = engine.root()
        rows = _journal(root)
        left = [row for row in rows if not (row.get("done") and (row["from"], row["to"]) in logged)]
        if len(left) != len(rows):
            _record(root, left)
    return len(rows) - len(left)


def _check(target) -> None:
    if not isinstance(target, str) or not TARGET.match(target):
        raise ValueError("target must be a Company's or an Agent's profile, or a Company's shared space")
