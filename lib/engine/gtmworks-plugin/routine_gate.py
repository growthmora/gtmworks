"""What gtmworks's gates before a Routine's Agent wakes share (#4204, #5424): the file a Routine's ``script`` names, the key of
its profile that file asks the plugin with, and Hermes's own word for a Routine that stays asleep. One gate looks for something
new (routine_looks.py), the other reads what other Agents' Routines did (routine_after.py)."""
from __future__ import annotations

import hmac
import os
import re
import secrets
from pathlib import Path

NAME = "gtmworks"
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
JOB = re.compile(r"^[0-9a-f]{6,64}$")
ASLEEP = '{"wakeAgent": false}'
# The Runs whose first answer was told of already, by the gate that keeps it.
_begun: set[tuple[str, str]] = set()
STUB = '''"""Written by gtmworks for the Routine this file is named by; the choice a person made for it writes and removes this file."""
import runpy
import sys

sys.exit(runpy.run_path({script!r})["main"](__file__))
'''


def key(home: Path, make: bool = False) -> str:
    """The profile's own gate key, which is not the Engine's; empty with none made yet."""
    path = Path(home) / "plugin-data" / NAME / "look.key"
    if make and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="ascii") as out:
            out.write(secrets.token_hex(32))
    return path.read_text(encoding="ascii") if path.exists() else ""


def check(home: Path, given: str) -> None:
    held = key(home)
    if not held or not hmac.compare_digest(held.encode(), given.encode()):
        raise PermissionError("key")


def _file(home: Path, name: str) -> Path:
    folder = Path(home) / "scripts"
    folder.mkdir(exist_ok=True)
    return folder / name


def write(home: Path, name: str) -> None:
    key(home, make=True)
    _file(home, name).write_text(STUB.format(script=str(Path(__file__).with_name("look_script.py"))), encoding="utf-8")


def remove(home: Path, name: str) -> None:
    _file(home, name).unlink(missing_ok=True)


def began(ctx, keep) -> None:
    """`keep(job, run)` at the first answer of a Routine's Run, from which on it may have done something."""
    run = ctx.current_cron_execution()
    if run is None or (keep.__module__, run.execution_id) in _begun:
        return
    if len(_begun) > 2000:
        _begun.clear()
    _begun.add((keep.__module__, run.execution_id))
    keep(run.job_id, run.execution_id)


async def respond(request, workers, answer, then=None):
    """One route's answer over HTTP: `answer(body)` on a worker, its refusals as statuses, and `then(body, said)` after it."""
    import asyncio
    from aiohttp import web
    try:
        body = await request.json()
        said = await asyncio.get_running_loop().run_in_executor(workers, answer, body)
    except PermissionError:
        return web.json_response({"detail": "key"}, status=401)
    except ValueError as error:
        return web.json_response({"detail": str(error)}, status=422)
    if then:
        then(body, said)
    return web.json_response(said)
