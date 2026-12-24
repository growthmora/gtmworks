"""A Routine that runs only when something is new (#4204, ADR 0079): before Hermes wakes the Agent, gtmworks looks at the
chosen App with no model, and only something new starts the Run, which is told what it is.

The gate is Hermes's own: a cron job's ``script`` runs first and its last line ``{"wakeAgent": false}`` skips the Agent
(cron/scheduler_prompt.py ``_parse_wake_gate``). The script is gtmworks's fixed code (look_script.py): `turn_on` writes one
small file a Routine, named by the Routine, and no route, screen or tool takes a script, a command or a path. What a person
chooses is data: an App from SOURCES, a kind of record and a filter, each checked before it is kept.

The App's connection lives in this process, the gateway, so the look is made here, on routes of its own listener:

- ``POST /gtmworks/routine-looks/kinds`` and ``/fields``: what there is to choose from, with the Engine's key;
- ``POST /gtmworks/routine-looks/on`` and ``/off``: the choice turned on or off for one Routine, with the Engine's key;
- ``POST /gtmworks/routine-look``: one look, asked by the script, which holds the profile's own look key and not the
  Engine's. Hermes hands a script neither the Engine's key nor the listener's address, which is the install network's alone
  and never loopback (scripts/engine-listener-address.py), so the gateway writes the address down as it starts (`ADDRESS`).

What a look saw counts as seen only once the Run it started was answered by its model (`began`), so a Run that could not
start is told the same again, and one that started and did not finish has it told once more (look_store.py `base`). A look that fails is never "nothing new": its script fails, and Hermes wakes the Agent with
the fault. A run a person or an Agent asked for ("Run now"), or an outside event started (#4203), is one with no
scheduled moment in Hermes's own ledger, and runs whatever the look finds.

It leans on private names of the Engine, which docs/engine-probes/routine-look/run.sh runs again at each bump of the pin.
"""
from __future__ import annotations

import hmac
import json
import logging
import os
import re
import secrets
import threading
import time
from pathlib import Path

from . import look_store, odoo_records
from .app_read import Refused, Unread

# What a Routine may look at, in the order the person's list shows. Each is a module with the functions of odoo_records.py.
SOURCES = {odoo_records.APP: odoo_records}
NAME = "gtmworks"
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# One look's whole time, and how much of it an App not connected yet is waited for: the gateway connects a profile's Apps
# on a pass of its own, up to two minutes after it started (docs/engine-probes/app-read.md). look_script.py waits longer.
SECONDS = 240.0
CONNECTS = 150.0
CALL_SECONDS = 30.0
# What a person waits for; gtmworks waits a little longer (lib/engine/routine-looks.mjs).
ASKED_SECONDS = 50.0
# The looks' own threads, so one that waits on a slow App never holds one of the gateway's, which its Agents' work needs.
WORKERS = 4
# How long after a look that woke nobody the empty session Hermes made for it is taken off.
SWEEP_AFTER = 20.0
# Where the listener answers, in the Engine's own data folder; look_script.py reads it.
ADDRESS = Path("plugin-data") / NAME / "look.address"
ASLEEP = '{"wakeAgent": false}'
STUB = '''"""Written by gtmworks for the Routine this file is named by; its choice "Only when something is new" writes and removes it."""
import runpy
import sys

sys.exit(runpy.run_path({script!r})["main"](__file__))
'''

logger = logging.getLogger(__name__)
_begun: set[str] = set()


class Look:
    """The looks of one profile, inside its scope. `call(server, tool, arguments, timeout)` is the Engine's ``call_mcp``,
    `held` the Apps the profile has on, `engine` what of Hermes it uses (`_Engine`)."""

    def __init__(self, home: Path, call, held, engine, seconds: float, *, sleep=time.sleep):
        self.home, self.call, self.held, self.engine, self.sleep = Path(home), call, held, engine, sleep
        self.started = time.monotonic()
        self.until = self.started + seconds

    def _ask(self, server, tool, arguments):
        """One call to the App, waited for while the gateway has not connected it yet."""
        while True:
            left = self.until - time.monotonic()
            if left <= 1:
                raise Unread("time", "it took too long to answer")
            said = self.call(server, tool, arguments, min(CALL_SECONDS, left))
            waiting = isinstance(said, dict) and "is not connected" in str(said.get("error") or "")
            if not waiting or time.monotonic() - self.started > min(CONNECTS, self.until - self.started - 5):
                return said
            self.sleep(3)

    def _source(self, name):
        source = SOURCES.get(name) if isinstance(name, str) else None
        if source is None:
            raise ValueError("source")
        return source

    def kinds(self, name) -> dict:
        source = self._source(name)
        return {"state": "read", "kinds": source.kinds(self._ask)} if source.APP in self.held() else {"state": "no_app"}

    def fields(self, name, kind) -> dict:
        source = self._source(name)
        asked = source.check({"kind": kind, "filter": None})
        return {"state": "read", "fields": source.fields(self._ask, asked["kind"])} if source.APP in self.held() else {"state": "no_app"}

    def turn_on(self, job: str, name, asked) -> dict:
        """The choice on for one Routine, from now: what the App holds already is seen."""
        source = self._source(name)
        asked = source.check(asked)
        found = self.engine.job(job)
        if found is None:
            return {"state": "missing"}
        # A job made in Hermes itself may run a script of its own, which is never replaced.
        if found.get("no_agent") or found.get("script") not in (None, "", look_store.script_name(job)):
            return {"state": "own_script"}
        # Hermes looks at a watched page first, and one that did not change stops the Routine before this look is made.
        if found.get("monitor_url") or found.get("monitor_script"):
            return {"state": "watches_page"}
        if source.APP not in self.held():
            return {"state": "no_app"}
        look = source.describe(self._ask, asked)
        seen = source.since_now(self._ask, look)
        self._sweep_files()
        self._key(make=True)
        self._file(job).write_text(STUB.format(script=str(Path(__file__).with_name("look_script.py"))), encoding="utf-8")
        look_store.keep(job, name, look, seen)
        if found.get("script") != look_store.script_name(job) and not self.engine.set_script(job, look_store.script_name(job)):
            self._forget(job)
            return {"state": "missing"}
        return {"state": "on"}

    def turn_off(self, job: str) -> dict:
        found = self.engine.job(job)
        if found is None:
            return {"state": "missing"}
        if found.get("script") == look_store.script_name(job) and not self.engine.set_script(job, None):
            return {"state": "missing"}
        self._forget(job)
        return {"state": "off"}

    def look(self, job: str, key: str) -> dict:
        """One look, for the script: ``{say}``, what it prints for Hermes, or ``{failed, say}``."""
        held = self._key()
        if not held or not hmac.compare_digest(held.encode(), key.encode()):
            raise PermissionError("key")
        row = look_store.get(job)
        if row is None:
            return {"failed": True, "say": "The check for something new could not be made: this Routine has none set."}
        run = self.engine.run(job)
        # A run with no scheduled moment is one somebody asked for. A run Hermes cannot name is not kept asleep either.
        asked = run is None or not run.get("scheduled_instant")
        source, look = SOURCES.get(row["source"]), row["look"]
        try:
            if source is None or source.APP not in self.held():
                raise Unread("app", "the app is not connected to this Agent any more")
            start, again = look_store.base(row, self.engine.ended_as)
            rows, total, seen = source.news(self._ask, look, start)
        except Exception as error:  # noqa: BLE001 - whatever stopped the look, it is said: it never passes for nothing new
            said = str(getattr(error, "said", None) or "")[:300]
            logger.warning("gtmworks: the look of Routine %s failed: %s %s", job, type(error).__name__, error)
            look_store.looked(row, "failed")
            return {"failed": True, "say": f"The check for something new in {_named(row)} failed{': ' + said if said else ''}."}
        if rows:
            look_store.looked(row, "new", seen, run["id"] if run else None)
            return {"say": _told(row, rows, total, self.engine.refuses, again)}
        if asked:
            look_store.looked(row, "asked")
            return {"say": f"Nothing is new in {_named(row)}. This run was asked for outside its schedule, so do the task as it is written."}
        look_store.looked(row, "nothing")
        return {"say": ASLEEP}

    def _file(self, job: str) -> Path:
        folder = self.home / "scripts"
        folder.mkdir(exist_ok=True)
        return folder / look_store.script_name(job)

    def _key(self, make: bool = False) -> str:
        path = self.home / "plugin-data" / NAME / "look.key"
        if make and not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="ascii") as out:
                out.write(secrets.token_hex(32))
        return path.read_text(encoding="ascii") if path.exists() else ""

    def _forget(self, job: str) -> None:
        look_store.forget(job)
        self._file(job).unlink(missing_ok=True)

    def _sweep_files(self) -> None:
        """What was kept for a Routine deleted since."""
        for job in look_store.jobs():
            if self.engine.job(job) is None:
                self._forget(job)


def _named(row: dict) -> str:
    look, source = row["look"], SOURCES.get(row["source"])
    return f"{getattr(source, 'NAME', row['source'])}, {look['name']} ({look['kind']})"


AGAIN = ("The Run before this one did not finish. What it was told is listed again, so check what it did already before you "
         "do any of it again.\n")


def _told(row: dict, rows: list[dict], total: int, refuses, again: bool = False) -> str:
    """What the Run is told. Hermes stops a Run whose prompt reads as orders to an Agent (`refuses`), and a record so named
    would stop this one at every look, so its words are left out and its id stays."""
    source, where = SOURCES[row["source"]], row["look"]["where"]
    only = f" where {where['field']} {where['compare']} {where['value']}" if where else ""
    # A record's own words cannot close the block Hermes puts this text in.
    lines = [source.line(one) for one in rows]
    lines = [source.line(one, withheld=True) if refuses(said) else said for one, said in zip(rows, lines)]
    listed = "\n".join(lines).replace("```", "'''")
    end = ("These are all of them, so there is no need to look for what is new again." if total <= len(rows) else
           f"These are the first {len(rows)} of {total}; the rest come with the Routine's next run.")
    return (f"{AGAIN if again else ''}New in {_named(row)}{only}: {total} created or changed since the last look. One a line, times in UTC:\n"
            f"{listed}\n{end}")


class _Engine:
    """What of Hermes a look uses, for the profile whose scope is entered."""

    def __init__(self, home: Path):
        self.home = home

    def _store(self):
        from hermes_cli.web_server_cron import _cron_store_scope
        return _cron_store_scope(self.home)

    def job(self, job: str) -> dict | None:
        with self._store() as jobs:
            return jobs.get_job(job)

    def set_script(self, job: str, script: str | None) -> bool:
        with self._store() as jobs:
            return bool(jobs.update_job(job, {"script": script}))

    def run(self, job: str) -> dict | None:
        """The run going now, of Hermes's own ledger: its id and the moment it was scheduled for, none when asked for."""
        from cron.executions import cancellable_execution
        with self._store():
            return cancellable_execution(job)

    def ended_as(self, run: str) -> str | None:
        """How a Run of the ledger ended, None for one going or forgotten there."""
        from cron.executions import get_execution
        with self._store():
            found = get_execution(run)
        return found["status"] if found else None

    def ends(self) -> dict:
        """The profile's Runs that did not finish, of its last five hundred fires."""
        from cron.executions import list_executions
        with self._store():
            return {run["id"]: run["status"] for run in list_executions(limit=500) if run["status"] in ("failed", "unknown", "cancelled")}

    def refuses(self, text: str) -> bool:
        """Whether Hermes would stop a Run told this (cron/scheduler_prompt.py ``_scan_assembled_cron_prompt``)."""
        from . import engine_moved
        return bool(engine_moved.name("_scan_cron_skill_assembled", "cron.prompt_scan", "tools.cronjob_prompt_scan")(text)[1])

    def sweep(self, job: str) -> None:
        """The empty sessions Hermes made for this Routine's looks that woke nobody, taken off with Hermes's own delete of
        an empty session: it makes one for every fire, before the script is asked."""
        from . import engine_store
        from cron.executions import get_execution
        db = engine_store.acquire(self.home / "state.db")
        try:
            for row in db.list_cron_job_runs(job, limit=50):
                if row.get("message_count"):
                    continue
                with self._store():
                    run = get_execution(str(row.get("cron_execution_id") or ""))
                if run and run.get("status") == "completed":
                    db.delete_session_if_empty(row["id"])
        finally:
            engine_store.release(db)


def began(ctx) -> None:
    """The first answer of a Routine's Run: what its look saw is seen, unless the Run does not finish."""
    run = ctx.current_cron_execution()
    if run is None or run.execution_id in _begun:
        return
    if len(_begun) > 1000:
        _begun.clear()
    _begun.add(run.execution_id)
    look_store.began(run.job_id, run.execution_id)


ACTS = ("kinds", "fields", "on", "off")


def answer(body, act: str, look_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `look_of(profile, seconds)` enters the
    profile and gives its `Look`."""
    profile = body.get("profile") if isinstance(body, dict) else None
    if not isinstance(profile, str) or not PROFILE.match(profile):
        raise ValueError("profile")
    job = body.get("job")
    if act in ("on", "off", "look") and (not isinstance(job, str) or not look_store.JOB.match(job)):
        raise ValueError("job")
    if act == "look":
        if not isinstance(body.get("key"), str):
            raise PermissionError("key")
        with look_of(profile, SECONDS) as look:
            return look.look(job, body["key"])
    with look_of(profile, ASKED_SECONDS) as look:
        try:
            if act == "kinds":
                return look.kinds(body.get("source"))
            if act == "fields":
                return look.fields(body.get("source"), body.get("kind"))
            return look.turn_on(job, body.get("source"), body.get("look")) if act == "on" else look.turn_off(job)
        except (Unread, Refused) as unread:
            return {"state": "unread", "said": str(getattr(unread, "said", None) or "")[:300]}


def register(ctx) -> None:
    from contextlib import contextmanager
    from . import apps

    @contextmanager
    def look_of(profile: str, seconds: float):
        from gateway.run import _profile_runtime_scope
        from hermes_cli.profiles import get_profile_dir
        home = Path(get_profile_dir(profile))
        if not home.is_dir():
            raise ValueError("profile")
        with _profile_runtime_scope(home):
            yield Look(home, ctx.call_mcp, lambda: apps.held(home), _Engine(home), seconds)

    def swept(profile: str, job: str) -> None:
        try:
            with look_of(profile, SECONDS) as look:
                look_store.keep_ends(look.engine.ends())
                look.engine.sweep(job)
        except Exception as error:  # noqa: BLE001 - what is left is done after the next look
            logger.info("gtmworks: a look was not tidied after: %s", type(error).__name__)

    # Hermes wires a plugin's factories once each by their qualified name, so this one's is its own (app_read.py `serve`).
    def wire_looks(app, adapter) -> None:
        import asyncio
        from concurrent.futures import ThreadPoolExecutor
        from aiohttp import web

        workers = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="gtmworks-look")

        def route(act: str):
            async def handle(request):
                # A look is asked by the script, which holds the profile's look key alone (`Look.look`).
                refused = None if act == "look" else adapter._check_auth(request)
                if refused is not None:
                    return refused
                try:
                    body = await request.json()
                    said = await asyncio.get_running_loop().run_in_executor(workers, answer, body, act, look_of)
                except PermissionError:
                    return web.json_response({"detail": "key"}, status=401)
                except ValueError as error:
                    return web.json_response({"detail": str(error)}, status=422)
                if said.get("say") == ASLEEP:
                    timer = threading.Timer(SWEEP_AFTER, swept, (body["profile"], body["job"]))
                    timer.daemon = True
                    timer.start()
                return web.json_response(said)
            return handle

        from gateway.platforms.shared_ingress import listener_base_url
        from hermes_constants import get_process_hermes_home
        address = get_process_hermes_home() / ADDRESS
        address.parent.mkdir(parents=True, exist_ok=True)
        address.write_text(listener_base_url(adapter._host, adapter._port), encoding="ascii")
        app.router.add_post("/gtmworks/routine-look", route("look"))
        for act in ACTS:
            app.router.add_post(f"/gtmworks/routine-looks/{act}", route(act))

    ctx.register_platform_handler("api_server", wire_looks)
    ctx.register_hook("post_api_request", lambda **_kwargs: began(ctx))


# Hermes's own scheduling tool, which every Agent has, takes a script, a folder of the Engine's and a job that is a script
# alone. No Agent supplies one (ADR 0018, ADR 0079); an empty value passes, as models fill in arguments they do not use.
SCHEDULER = "cronjob_manage"
NO_SCRIPT = ("A Routine cannot run a script or a command, or work in a folder of the Engine: gtmworks keeps those off. Leave out "
             "script, no_agent and workdir, and give monitor a web address only. For a Routine that runs only when something is "
             "new in an app, a person turns on \"Only when something is new\" in its settings.")
NOT_YOURS = ("This Routine runs only when something is new in an app, which a person turned on. Leave out script and monitor: a "
             "person changes that in the Routine's settings.")


def refusal(args, resolve=None) -> str | None:
    """Why a call of Hermes's scheduling tool is refused, None when it is not. The arguments are read as the tool reads
    them (tools/cronjob_tools.py ``_cronjob_handler``, ``_split_monitor_arg``)."""
    if not isinstance(args, dict):
        return None
    monitor = args.get("monitor")
    if monitor is None:
        page = not args.get("monitor_script")
    else:
        page = isinstance(monitor, str) and (not monitor.strip() or monitor.strip().lower().startswith(("http://", "https://")))
    if args.get("script") or args.get("workdir") or args.get("no_agent") or args.get("interpreter") or not page:
        return NO_SCRIPT
    watches = args.get("monitor") or args.get("monitor_url")
    if (args.get("script") is not None or watches) and str(args.get("action") or "").strip().lower() == "update":
        # An empty script on an update takes the job's own off, which is the person's choice when it is gtmworks's; and a
        # page watched beside it would stop the Routine before the look (`Look.turn_on`).
        if resolve is None:
            from cron.jobs import resolve_job_ref as resolve
        job = resolve(str(args.get("job_id") or ""))
        if job and job.get("script") == look_store.script_name(str(job.get("id"))):
            return NOT_YOURS
    return None
