"""The Library's writes in an Agent's own folder of the Company's work folder (#1263, docs/engine-probes/library-writes.md).

An install mounts the work folder read-only into the Engine (#395), so the Engine's own file routes cannot write it, and
the profile's ssh workspace, which reaches the work sandbox that holds it, writes only UTF-8 text into a folder that
already exists (hermes_cli/ssh_workspace_fs.py). The plugin adds the three writes the Library needs, through the same ssh
workspace the Engine's `/api/fs/*` routes use for that profile (hermes_cli.web_routers.files._fs_backend): the write
happens in the sandbox, as the profile's own ssh user, and never on the Engine's disk.

- `upload(target, folder, name, size, chunks)`: one file of `size` bytes, at most LIMIT (`limit` when a caller's own copy
  needs more), sent as it arrives into a hidden file beside the target and linked to its name only once every byte is
  there, so a cut upload leaves nothing; with
  `replace`, a file already of that name is replaced by renaming the hidden file onto it (a project's IDEA.md, #1497),
  never a name that is a link or a folder; with `expect` too (the SHA-256 of the file the writer read, or `none` for no
  file), only while the file is still that one, checked in the same script just before the rename, so a write that
  landed since is kept, never replaced. Every replace of one file through the plugin runs under one lock of the
  plugin's (`_replacing`), so a person's save can never land between a generation's check and its rename; a writer
  outside the plugin (the Agent's own file tool) takes no lock, and only the check covers it;
- `make(target, folder, name)`: one folder;
- `remove(target, folder, name)`: one file, or one folder that holds nothing.

Every place is named by the profile, a folder of plain names inside its own folder of the work folder (`/work/<profile>`)
and one more plain name, never by a path: no `..`, no hidden name, no slash, backslash or control character, and no
colon in a new name. In the sandbox the folder is entered first and must be exactly the one asked for once every link is
resolved (`pwd -P`): a folder that is, or lies behind, a link is missing. The write is then made relative to it, so a link swapped in afterwards
does not move it. A name that is itself a link is never written through, nor deleted."""
from __future__ import annotations

import asyncio
import os
import re
import secrets
import shlex
import signal
import threading
import time

# A Company's main Agent or an Agent, by its profile (lib/agent-toolsets.mjs).
TARGET = re.compile(r"^(co|ag)-[0-9a-f]{32}$")
# The Company's work folder in its sandbox, as every Agent's start folder is pinned under it (lib/agent-toolsets.mjs
# workFolder).
WORK = "/work"
# The largest file the Library takes, the size it serves a download back at (lib/engine/files.mjs libraryLimit).
LIMIT = 25 * 1024 * 1024
# The most names a folder is, as the Library opens one (lib/engine/files.mjs workSegments).
DEPTH = 8
# A name a new file or folder is given, and the name of one already there, which an Agent may have given a colon (#4615).
NAME = re.compile(r"^[^./\\:\x00-\x1f\x7f][^/\\:\x00-\x1f\x7f]{0,127}$")
HELD = re.compile(r"^[^./\\\x00-\x1f\x7f][^/\\\x00-\x1f\x7f]{0,127}$")
MARK = "__GTMWORKS_LIBRARY__:"
# One lock per file a replace writes, held while its script runs: the plugin's replaces of one file never interleave.
_replacing: dict[tuple[str, str, str], asyncio.Lock] = {}
# What a replace expects to find: the file's SHA-256, or no file at all.
EXPECT = re.compile(r"^(none|[0-9a-f]{64})$")


class Missing(Exception):
    """The folder asked for is not there, or is not this Agent's own; or the entry is not there."""


class Exists(Exception):
    """Something of that name is already there."""


class NotEmpty(Exception):
    """The folder still holds something."""


class TooLarge(Exception):
    """The file is larger than LIMIT."""


class Unavailable(Exception):
    """The profile's ssh workspace did not answer: the sandbox is stopped, or the profile has none."""


class Cut(Exception):
    """Fewer or more bytes arrived than the upload said it would send."""


class Changed(Exception):
    """The file to replace is no longer the one the writer read (`expect`)."""


def place(target: str, folder: str, name: str, *, depth: int = DEPTH, held: bool = False) -> tuple[str, str, str]:
    """The profile's own folder, the folder asked for under it, and the name, each checked; ValueError otherwise.
    `held`: the name is of something already there, not of something to make."""
    if not isinstance(target, str) or not TARGET.match(target):
        raise ValueError("target must be a Company's or an Agent's profile")
    parts = [] if folder in (None, "") else str(folder).split("/")
    if len(parts) > depth or any(not HELD.match(part) for part in parts):
        raise ValueError("folder must be plain names inside the Agent's folder")
    if not isinstance(name, str) or not (HELD if held else NAME).match(name):
        raise ValueError("name must be one plain name")
    return target, "/".join(parts), name


def _engine(target: str):
    """The profile's ssh workspace, as the Engine's own `/api/fs/*` routes reach it."""
    try:
        from hermes_cli.web_routers.files import _fs_backend
        backend = _fs_backend(target)
    except Exception as error:  # the Engine answers its own 503 here; the plugin says the same
        raise Unavailable(str(error) or "SSH workspace is unavailable") from error
    if backend is None:
        raise Unavailable("the profile has no ssh workspace")
    return backend


def _command(backend) -> list[str]:
    """The ssh command line to the sandbox, as the Engine streams a file there (SshWorkspaceFs.stream_file)."""
    return list(backend._env._build_ssh_command())


async def _dial(target: str, timeout: float | None = None) -> list[str]:
    """The ssh command line for the profile, off the event loop: an uncached workspace dials the sandbox first. With
    `timeout`, the dial runs on a daemon thread joined for that long: a workspace that never answers cannot outlast the
    caller's deadline, and `asyncio.run` never waits for that thread on its way out."""
    if timeout is None:
        return await asyncio.to_thread(lambda: _command(_engine(target)))
    box = {}

    def runner():
        try:
            box["value"] = _command(_engine(target))
        except BaseException as error:  # noqa: BLE001 - given back to the caller, as a thread's exception is
            box["error"] = error

    thread = threading.Thread(target=runner, daemon=True)
    thread.start()
    thread.join(timeout)
    if thread.is_alive():
        raise Unavailable("the sandbox did not answer in time")
    if "error" in box:
        raise box["error"]
    return box["value"]


def _enter(work: str, target: str, folder: str, make_root: bool = False) -> str:
    """Shell that enters the folder asked for, refusing a folder that is, or lies behind, a link."""
    root = f"{work}/{target}"
    at = f"{root}/{folder}" if folder else root
    made = f'[ -e "$root" ] || [ -L "$root" ] || mkdir -- "$root" 2>/dev/null || true\n' if make_root else ""
    return f"""
root={shlex.quote(root)}
at={shlex.quote(at)}
{made}cd -P -- "$at" 2>/dev/null || {{ printf '{MARK}missing\\n'; exit 44; }}
[ "$(pwd -P)" = "$at" ] || {{ printf '{MARK}missing\\n'; exit 44; }}
"""


# `ln -T` takes the name as a file always: a folder of that name made while the bytes streamed is `exists`, never a
# folder the link lands inside (Codex, #1283).
# With `replace`, `mv -T` renames the hidden file onto the name in one step: a reader sees the old file or the new one,
# never part of either, and a name that is a link or a folder is `exists`, never written through.
def upload_script(work: str, target: str, folder: str, name: str, size: int, replace: bool = False, expect: str | None = None) -> str:
    # Short and hidden whatever the name: a name of many UTF-8 bytes that fits the disk must not make it too long.
    temp = f".gtmworks-upload-{secrets.token_hex(8)}"
    there = '[ -L "./$name" ] || [ -d "./$name" ]' if replace else '[ -e "./$name" ] || [ -L "./$name" ]'
    # The file as it is now, checked just before the rename: one another writer changed since it was read is kept.
    still = (f'now=$(if [ -f "./$name" ]; then sha256sum -- "./$name" | cut -c1-64; else echo none; fi)\n'
             f'[ "$now" = {shlex.quote(expect)} ] || {{ printf \'{MARK}changed\\n\'; exit 49; }}\n') if replace and expect else ''
    place_it = (still + f'{{ [ -L "./$name" ] || [ -d "./$name" ]; }} && {{ printf \'{MARK}exists\\n\'; exit 45; }}\n'
                f'mv -f -T -- "./$tmp" "./$name" 2>/dev/null || {{ printf \'{MARK}exists\\n\'; exit 45; }}'
                if replace else
                f'ln -T -- "./$tmp" "./$name" 2>/dev/null || {{ printf \'{MARK}exists\\n\'; exit 45; }}')
    return _enter(work, target, folder, make_root=not folder) + f"""
name={shlex.quote(name)}
tmp={shlex.quote(temp)}
if {there}; then printf '{MARK}exists\\n'; exit 45; fi
trap 'rm -f -- "./$tmp"' EXIT HUP INT TERM
head -c {int(size) + 1} > "./$tmp" || {{ printf '{MARK}failed\\n'; exit 47; }}
got=$(wc -c < "./$tmp" | tr -d ' ')
[ "$got" = {int(size)} ] || {{ printf '{MARK}cut:%s\\n' "$got"; exit 48; }}
{place_it}
printf '{MARK}done:%s\\n' "$got"
"""


def make_script(work: str, target: str, folder: str, name: str) -> str:
    return _enter(work, target, folder, make_root=not folder) + f"""
name={shlex.quote(name)}
if [ -e "./$name" ] || [ -L "./$name" ]; then printf '{MARK}exists\\n'; exit 45; fi
mkdir -- "./$name" 2>/dev/null || {{ printf '{MARK}exists\\n'; exit 45; }}
printf '{MARK}done\\n'
"""


def remove_script(work: str, target: str, folder: str, name: str) -> str:
    return _enter(work, target, folder) + f"""
name={shlex.quote(name)}
if [ -L "./$name" ]; then printf '{MARK}missing\\n'; exit 44; fi
if [ -d "./$name" ]; then
  if [ -n "$(ls -A -- "./$name" 2>/dev/null)" ]; then printf '{MARK}notEmpty\\n'; exit 46; fi
  rmdir -- "./$name" 2>/dev/null || {{ printf '{MARK}notEmpty\\n'; exit 46; }}
  printf '{MARK}done:folder\\n'
elif [ -f "./$name" ]; then
  rm -f -- "./$name" || {{ printf '{MARK}failed\\n'; exit 47; }}
  printf '{MARK}done:file\\n'
else printf '{MARK}missing\\n'; exit 44; fi
"""


def _said(output: bytes) -> str:
    for line in output.decode("utf-8", errors="replace").splitlines():
        if line.startswith(MARK):
            return line[len(MARK):].strip()
    return ""


def _answer(said: str):
    word = said.split(":", 1)[0]
    if word == "missing":
        raise Missing()
    if word == "exists":
        raise Exists()
    if word == "notEmpty":
        raise NotEmpty()
    if word == "cut":
        raise Cut()
    if word == "changed":
        raise Changed()
    if word != "done":
        raise Unavailable("the sandbox did not finish the change")
    return said.split(":", 1)[1] if ":" in said else ""


async def _stop(process, end: float) -> None:
    """Ends a script's whole session, and waits for it inside what is left of the script's own deadline."""
    if process.returncode is None:
        # The script is its own session, so its whole tree dies: a bash child left behind would hold the pipe and
        # keep the callback waiting after Hermes stopped reading it.
        try:
            os.killpg(os.getpgid(process.pid), signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            try:
                process.kill()
            except ProcessLookupError:
                pass
        # Cleanup stays inside what is left of this script's own deadline (at most a second), so a caller with a
        # tiny hook budget can still return its failure line.
        left = min(1.0, max(0.0, end - time.monotonic()))
        if left:
            try:
                await asyncio.wait_for(process.wait(), timeout=left)
            except (asyncio.TimeoutError, TimeoutError):
                pass
        if process.returncode is None:
            try:
                process._transport.close()
            except Exception:  # noqa: BLE001 - the killed process is reaped by its watcher thread either way
                pass


async def _run(command: list[str], script: str, chunks=None, *, timeout: float = 120):
    """Runs one script in the sandbox, its standard input the chunks given (none: nothing), and answers what it said. A
    sandbox that stops reading early (a name already there) still says why."""
    end = time.monotonic() + timeout
    # The start is shielded: a deadline that lands while the process is being started would make asyncio close only the
    # shell it started, and the script's own children, in their own session, would run on after the caller was told the
    # copy failed (#2472). The start finishes, and then the whole session is stopped.
    starting = asyncio.ensure_future(asyncio.create_subprocess_exec(
        *command, f"bash -c {shlex.quote(script)}", start_new_session=True,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL))
    try:
        process = await asyncio.shield(starting)
    except BaseException:
        await asyncio.wait({starting})
        if not starting.cancelled() and starting.exception() is None:
            await _stop(starting.result(), end)
        raise

    # The chunks are read in this task and nowhere else: a request's body, read from another task under the dashboard's
    # middleware, arrives empty (docs/engine-probes/library-writes.md, section 3). The sandbox's answer is read beside it.
    answer = asyncio.ensure_future(process.stdout.read())
    try:
        async with asyncio.timeout(timeout):
            try:
                if chunks is not None:
                    async for chunk in chunks:
                        process.stdin.write(chunk)
                        await process.stdin.drain()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                process.stdin.close()
            output = await answer
            await process.wait()
    except BaseException as error:
        answer.cancel()
        await _stop(process, end)
        if isinstance(error, asyncio.TimeoutError):
            raise Unavailable("the sandbox did not answer in time") from error
        raise
    return _said(output)


async def upload(target: str, folder: str, name: str, size: int, chunks, *, command=None, work: str = WORK, replace: bool = False,
                 expect: str | None = None, limit: int = LIMIT, timeout: float = 120) -> dict:
    """One file into the folder: `size` bytes, read from `chunks` as they arrive. Refused whole when `size` is over
    `limit` (the Library's download limit unless a caller's own copy needs more), before a byte is read."""
    target, folder, name = place(target, folder, name)
    if not isinstance(size, int) or size < 0:
        raise ValueError("size must be the file's length in bytes")
    if size > limit:
        raise TooLarge()
    if expect is not None and (not replace or not EXPECT.match(expect)):
        raise ValueError("expect is a replaced file's SHA-256, or none")
    command = command if command is not None else await _dial(target)
    stopped = []

    # More bytes than the upload said: the chunk that crosses `size` is still sent, so the sandbox counts more than it
    # was told and keeps nothing, and nothing after it is read. The upload is cut, not too large: its length was wrong.
    async def counted():
        sent = 0
        async for chunk in chunks:
            sent += len(chunk)
            yield chunk
            if sent > size:
                stopped.append(True)
                return

    script = upload_script(work, target, folder, name, size, replace, expect)
    if replace:
        lock = _replacing.setdefault((target, folder, name), asyncio.Lock())
        async with lock:
            said = await _run(command, script, counted(), timeout=timeout)
    else:
        said = await _run(command, script, counted(), timeout=timeout)
    if stopped:
        raise Cut()
    written = _answer(said)
    return {"path": f"{folder}/{name}" if folder else name, "size": int(written or 0)}


async def make(target: str, folder: str, name: str, *, command=None, work: str = WORK, timeout: float = 120) -> dict:
    """One folder in the folder; a folder that would be deeper than the Library opens is refused."""
    target, folder, name = place(target, folder, name, depth=DEPTH - 1)
    command = command if command is not None else await _dial(target)
    _answer(await _run(command, make_script(work, target, folder, name), timeout=timeout))
    return {"path": f"{folder}/{name}" if folder else name}


async def remove(target: str, folder: str, name: str, *, command=None, work: str = WORK) -> dict:
    """One file, or one folder that holds nothing, of the folder."""
    target, folder, name = place(target, folder, name, held=True)
    command = command if command is not None else await _dial(target)
    kind = _answer(await _run(command, remove_script(work, target, folder, name)))
    return {"path": f"{folder}/{name}" if folder else name, "kind": kind}
