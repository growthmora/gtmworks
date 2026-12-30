"""No Agent writes over a file it has not seen as it is now.

Hermes tells an Agent that ``write_file`` refuses, the file untouched, when the chat has not read the whole of a file that is
there, or when the file changed since (tools/builtin/files/guards.py). It is what keeps two chats of one Agent, an Agent and its
person, or an Agent and its own sub-agents from losing each other's work. But Hermes looks at the file on its own machine
(tools/builtin/files/tracking.py ``_file_version``), where a file of the work sandbox never is, so in an install it refused
nothing: a chat that wrote ``report.md`` took the place of the report another chat had made, and said it was done.

The same rule is kept here for the file where it lies, with Hermes's own words. What a chat has seen of a file is its bytes'
own SHA-256, kept in this process as Hermes keeps its own: after a restart of the Engine a file is read once more.

- Seen whole: read to its last line, in one read or page after page, or written by this chat. A key hidden in what was read
  is not seen, as writing it back would lose it.
- ``patch`` needs no more than the words it changes, as Hermes has it; a file seen whole before one is seen whole after it.
- A file that is not there, or is empty, is written.
"""
from __future__ import annotations

import json
import shlex
import threading
from collections import OrderedDict

READ, WRITE, PATCH = "read_file", "write_file", "patch"
# The chats kept, and the files of one: the newest.
CHATS, FILES = 500, 500
NONE = "none"
REDACTED = "«redacted"
CHANGED = "it was modified since you last read it (your person, another chat or another agent)."
UNSEEN = "it exists and this chat has not seen its full current content."

_lock = threading.Lock()
# By chat, and the file's path: the bytes seen, and the line the reading goes on at, None once it was seen whole.
_seen: OrderedDict[tuple[str, str], OrderedDict[str, tuple[str, int | None]]] = OrderedDict()


def _files(profile: str, chat: str) -> OrderedDict:
    files = _seen.setdefault((profile, chat), OrderedDict())
    _seen.move_to_end((profile, chat))
    while len(_seen) > CHATS:
        _seen.popitem(last=False)
    return files


def _keep(profile: str, chat: str, path: str, state: tuple[str, int | None] | None) -> None:
    with _lock:
        files = _files(profile, chat)
        files.pop(path, None)
        if state is not None:
            files[path] = state
        while len(files) > FILES:
            files.popitem(last=False)


def _known(profile: str, chat: str, path: str) -> tuple[str, int | None] | None:
    with _lock:
        return _files(profile, chat).get(path)


def _where(path: str, chat: str) -> str:
    from terminal_backends.workspace_paths import _resolve_path_for_task
    return str(_resolve_path_for_task(path, chat))


def _now(path: str, chat: str) -> str | None:
    """The file's bytes now, by their SHA-256: NONE when it is not there or empty, None when nobody could say."""
    from terminal_backends.lifecycle import ensure_task_env
    env = ensure_task_env(chat)
    if env is None:
        return None
    at = shlex.quote(path)
    told = env.execute(f"if [ -s {at} ]; then sha256sum < {at} | cut -c1-64; elif [ ! -e {at} ] || [ -f {at} ]; then echo {NONE}; fi",
                       timeout=10)
    said = str(told.get("output") or "").strip()
    return said if told.get("returncode") == 0 and (said == NONE or len(said) == 64) else None


def refused(tool: str, args, chat: str, profile: str) -> str | None:
    """Why this write would lose what the chat has not seen, or None to let the call run."""
    path = args.get("path") if isinstance(args, dict) else None
    if tool not in (WRITE, PATCH) or not isinstance(path, str) or not path.strip():
        return None
    at = _where(path, chat)
    known = _known(profile, chat, at)
    if tool == PATCH and known is None:
        return None
    now = _now(at, chat)
    if now is None or known == (now, None):
        return None
    if tool == PATCH:
        # What was seen is no longer what is there, or was never the whole: the file is not seen whole after this either.
        _keep(profile, chat, at, None)
        return None
    if now == NONE:
        return None
    from tools.builtin.files.guards import _stale_write_refusal
    return _stale_write_refusal(path, CHANGED if known is not None and known[0] != now else UNSEEN, at)["error"]


def _read(answer: dict, args: dict, now: str, known: tuple[str, int | None] | None) -> tuple[str, int | None] | None:
    """What the chat has seen of the file once it read these lines."""
    if known == (now, None):
        return known
    lines = [line.split("|", 1)[0] for line in str(answer.get("content") or "").split("\n")]
    numbers = [int(one) for one in lines if one.isdigit()]
    if REDACTED in str(answer.get("content")):
        return None
    if not numbers:
        return known
    onwards = known[1] if known is not None and known[0] == now and known[1] is not None else 1
    if numbers[0] > onwards:
        return known if known is not None and known[0] == now else None
    return now, None if answer.get("truncated") is False else max(onwards, numbers[-1] + 1)


def seen(tool: str, args, result, chat: str, profile: str) -> None:
    """After a call: what the chat has now seen of the file it read or wrote."""
    if tool not in (READ, WRITE, PATCH) or not isinstance(args, dict):
        return
    answer = json.loads(result) if isinstance(result, str) else result
    if not isinstance(answer, dict) or answer.get("error") or answer.get("extracted_document"):
        return
    if tool == READ:
        if not isinstance(args.get("path"), str) or not answer.get("content"):
            return
        at = _where(args["path"], chat)
        now = _now(at, chat)
        if now is not None:
            _keep(profile, chat, at, _read(answer, args, now, _known(profile, chat, at)))
        return
    for at in answer.get("files_modified") or []:
        # A patch leaves a file seen whole only where it was before (refused, above).
        if isinstance(at, str) and (tool == WRITE or _known(profile, chat, at) is not None):
            now = _now(at, chat)
            _keep(profile, chat, at, (now, None) if now is not None else None)
