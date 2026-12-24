"""An Agent is told of a file it handed over that did not arrive (Omar, 2026-12-23).

A reply hands a file over by a ``MEDIA:`` line, a link or its full path, and gtmworks reads it where it lies when its
person sees it (lib/media-tags.mjs, lib/reply-files.mjs). A file that is not there, is over 25 MB or lies outside the
Agent's folders is told to the person under the reply. Nobody told the Agent, so it said again that the file was sent.

So, as a turn starts, the reply before it is read once more: each file it named that the chat could not hand over is
told to the Agent in one note beside the person's new message (Hermes's ``pre_llm_call`` hook adds it to that message for
the model alone). Nothing is kept: the reply is in the turn's own history, and the files are looked for where they lie,
in the work folder the Engine reads (read-only) and the profile's own generated images, videos and voice notes. Only whether a file is
there and its size is read. A folder that cannot be read says nothing: it is never taken for a file that is gone.
"""
from __future__ import annotations

import os
import re
import stat
from pathlib import Path

WORK = "/work"
WORK_HERE = os.environ.get("GTMWORKS_WORK_FOLDER", "/opt/data/work")
# The most a chat hands over (lib/engine/files.mjs libraryLimit).
LARGEST = 25 * 1024 * 1024
# The sessions whose reply is a chat's (surface.py).
CHATS = ("tui", "cli")
MOST = 5

FENCE = re.compile(r"^ {0,3}(?:`{3,}|~{3,}).*?^ {0,3}(?:`{3,}|~{3,})[ \t]*$", re.S | re.M)
# The three ways the pages read, in the same order: the tag, a link's or a picture's target, a full path of the work folder.
TAG = re.compile(r"MEDIA:[ \t]*(?:`([^`\n]+)`|\"([^\"\n]+)\"|<([^>\n]+)>|\*\*([^*\n]+)\*\*|"
                 r"((?:/|\./)[^\n`\"]*?\.[A-Za-z0-9]{1,10})(?=[.,;:!?)\]}`\"'*_]*(?:\s|$))|(\S+\.[A-Za-z0-9]{1,10})(?=[.,;:!?)\]}`\"'*_]*(?:\s|$)))")
TARGET = re.compile(r"\]\([ \t]*<?((?:/work/|/opt/data/work/)[^\n<>\"]*?\.[A-Za-z0-9]{1,10})>?[ \t]*(?:\"[^\"\n]*\")?\)")
BARE = re.compile(r"(?<![\w/~.\\-])((?:/opt/data)?/work/[A-Za-z0-9_-]{1,64}/[^\n`\"«»“”,;،؛—–]*?\.[A-Za-z0-9]{1,10})(?=[.,;:!?)\]}»”’،؛؟*_`\"']*(?:\s|$))")

GONE = "it is not there"
LARGE = "it is over 25 MB, the most a chat can hand over"
# A Team chat's readers are more than the person who sent a file (lib/reply-files.mjs inAttachments).
SENT = "it lies in your attachments folder, which holds what people sent you in private too: copy it out of that folder first"
OUTSIDE = "it lies outside the folders a chat can hand over from"


def named(text: str) -> list[str]:
    """The files a reply hands over, as the paths it wrote, each once."""
    words = re.sub(r"(?:file://(?:localhost)?|sandbox:)(?=/)", "", text)
    found = [next(part for part in match.groups() if part) for match in TAG.finditer(words)]
    # A path inside a block of code is code, unless a tag says otherwise.
    prose = FENCE.sub("", words)
    found += TARGET.findall(prose) + BARE.findall(TAG.sub(" ", TARGET.sub(" ", prose)))
    paths = []
    for path in found:
        path = path.strip()
        if path.startswith("/opt/data/work/"):
            path = path[len("/opt/data"):]
        if path and path not in paths:
            paths.append(path)
    return paths


def _spaces(home: str) -> list[str]:
    """The Company's shared folder of the work folder, by the shared Skills folder this profile reads (``cs-<company>``)."""
    profile = Path(home).name
    if profile.startswith("co-"):
        return [f"cs-{profile[3:]}"]
    try:
        from hermes_cli.config import load_config_readonly
        folders = ((load_config_readonly() or {}).get("skills") or {}).get("external_dirs") or []
    except Exception:  # noqa: BLE001 - a config not read now leaves its paths unjudged
        return []
    return [found.group(0) for found in (re.search(r"cs-[0-9a-f]{32}(?=/)", str(one)) for one in folders) if found]


def fault(path: str, home: str, spaces: list[str], work: str | None = None) -> str:
    """Why the chat could not hand this file over, or nothing: it could, or it cannot be told now."""
    work = work or WORK_HERE
    profile = Path(home).name
    made = [f"{home}/cache/{kind}/" for kind in ("generated/images", "generated/videos", "audio")]
    if any(path.startswith(folder) for folder in made):
        here = Path(path)
    else:
        inside = path if path.startswith("/") else f"{WORK}/{profile}/{path.removeprefix('./')}"
        parts = inside.split("/")
        if ".." in parts or len(parts) < 4 or parts[1] != "work":
            return OUTSIDE
        if parts[2] != profile and parts[2] not in spaces:
            # A shared folder this session cannot tell is its own is left unsaid.
            return "" if parts[2].startswith("cs-") and not spaces else OUTSIDE
        if any(part.startswith(".") for part in parts[3:]):
            return OUTSIDE
        here = Path(work, *parts[2:])
    # A hidden or unmounted work folder is no proof that a file is gone.
    if not here.is_relative_to(home) and not os.path.isdir(work):
        return ""
    try:
        found = os.lstat(here)
    except FileNotFoundError:
        return GONE
    except OSError:
        return ""
    if not stat.S_ISREG(found.st_mode):
        return GONE if stat.S_ISDIR(found.st_mode) else ""
    return LARGE if found.st_size > LARGEST else ""


def _last_reply(history) -> str:
    """The words of the reply before this turn, after the ``MEDIA:`` tags the same turn wrote beside its calls: the chat
    draws those files with the reply (lib/reply-message-files.ts earlierFiles)."""
    reply, tags = None, []
    for row in reversed(history if isinstance(history, list) else []):
        if not isinstance(row, dict):
            continue
        if row.get("role") == "user" and reply is not None:
            break
        if row.get("role") != "assistant":
            continue
        said = row.get("content")
        if isinstance(said, list):
            said = "\n".join(str(part.get("text") or "") for part in said if isinstance(part, dict))
        said = said if isinstance(said, str) else ""
        if reply is None:
            reply = said
        elif row.get("tool_calls"):
            tags[:0] = [match.group(0) for match in TAG.finditer(said)]
    return "\n".join([*tags, reply or ""])


def note(history, platform: str, home: str, work: str | None = None) -> str:
    """What the Agent is told as its turn starts, or nothing when every file it handed over arrived."""
    if platform not in CHATS:
        return ""
    reply = _last_reply(history)
    if "/" not in reply and "MEDIA:" not in reply:
        return ""
    spaces = _spaces(home)
    own = f"{WORK}/{Path(home).name}/"
    told = [(path, why) for path in named(reply)
            if (why := (SENT if platform == "cli" and path.removeprefix(own).removeprefix("./").startswith("attachments/")
                        else fault(path, home, spaces, work)))]
    if not told:
        return ""
    lines = "\n".join(f"- {path}: {why}" for path, why in told[:MOST])
    return (f"[From gtmworks, not from the person: the chat could not hand over what your last reply named, so the "
            f"person does not have it.\n{lines}\nWhen it is still wanted, save it in your own folder, {WORK}/{Path(home).name}/, check that "
            f"it is there, and hand it over again.]")
