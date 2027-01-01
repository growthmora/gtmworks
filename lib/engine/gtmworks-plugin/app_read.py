"""A connected App's read tool called with no model (#4198, #4199): what every such read of gtmworks shares.

The App's connection lives in the gateway's process, so a read is a route on the gateway's own listener, added with the
Engine's ``register_platform_handler`` and calling the App through ``ctx.call_mcp`` (docs/engine-probes/app-read.md). Each
App's own reads are a module of their own: ad_spend.py (Meta Ads), sales.py (Odoo), visits.py (Google Analytics, #5160) and
odoo_records.py (Odoo, for a Routine's look, #4204, whose routes are routine_looks.py's).

A request names ``company``, the Company's main profile, and ``profiles``, its Agents' profiles, both named by gtmworks,
which alone knows whose they are and which Role may ask (app/api/numbers). It may name ``zone``, its reader's time zone, whose
days are the Company's while its main profile has none set (#4341). What a module keeps, it keeps in the main
profile's plugin data, so no Company reads another's; gtmworks's database holds none of it (ADR 0039).

The Engine's allowlist (scripts/engine-managed.yml ``mcp_allowlist``) names servers, not tools, so the tools a read may
call are READS below, checked before every call. The one App this plugin writes to is not read here: vercel_env.py (#5331). What an App answers beside the figures is never read or followed.

It leans on private names of the Engine, which docs/engine-probes/app-read/run.sh runs again at each bump of the pin: the
listener's ``_check_auth`` and ``gateway.run._profile_runtime_scope``.

A figure is whole or it is not shown: an App that fails, is signed out, answers with a cut result or in a shape not known
here makes the whole period unread. Amounts are added per currency and never across two.
"""
from __future__ import annotations

import contextlib
import json
import logging
import re
import threading
import time
from datetime import date, datetime, time as clock_time, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

# Every tool a read may call, by App. A tool that writes or spends is never added here.
READS = {
    "meta-ads": ("ads_get_ad_accounts", "ads_get_ad_entities"),
    "odoo": ("aggregate_records", "get_fields", "search_records", "list_models"),
    "google-analytics": ("get_account_summaries", "run_report"),
}
DAYS = (7, 30)
# A reading is given again for this long before the App is asked again.
KEPT_FOR = 15 * 60
# One request's whole time from when it arrived, its wait for a worker included; gtmworks waits a little longer
# (lib/engine/app-read.mjs), so nothing is read or saved for a caller already told that it was not.
SECONDS = 50.0
CALL_SECONDS = 30.0
MOST_PAGES = 200
# Each App's routes have threads of their own. A request that waits on a slow App holds one of these for up to SECONDS,
# never one of the gateway's own, which its Agents' work needs, nor one of another App's.
WORKERS = 4
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
CURRENCY = re.compile(r"^[A-Z]{3}$")

logger = logging.getLogger(__name__)
_guard = threading.Lock()
_locks: dict[tuple[str, str], threading.Lock] = {}


class Unread(Exception):
    """The App did not give the figure whole. ``said`` is the App's own error, when it answered with one."""

    def __init__(self, why: str, said: str | None = None):
        super().__init__(why)
        self.said = said


class Refused(Exception):
    """A read gtmworks will not make: a tool that is not in READS, or one a module's own rules refuse."""


def read_tool(call, server: str, tool: str, arguments: dict, shape: type = dict):
    """One allowed read tool's answer, an object or, with `shape`, a list. `call(server, tool, arguments)` is the Engine's
    ``call_mcp``."""
    if tool not in READS.get(server, ()):
        raise Refused(f"{server}/{tool}")
    try:
        said = call(server, tool, arguments)
    except Exception as error:
        logger.warning("gtmworks: %s/%s could not be called: %s", server, tool, type(error).__name__)
        raise Unread("call") from error
    return body_of(said, shape)


def body_of(said, shape: type | tuple[type, ...] = dict):
    """What an App answered a ``call_mcp`` with, whole and of this shape; Unread otherwise, with the App's own error in ``said``."""
    if isinstance(said, dict) and said.get("ok") is False and isinstance(said.get("error"), str):
        raise Unread("answer", said["error"])
    if isinstance(said, dict) and said.get("truncated"):
        raise Unread("cut")
    if not isinstance(said, dict) or said.get("ok") is not True:
        raise Unread("answer")
    for body in (said.get("structuredContent"), said.get("result")):
        if isinstance(body, str):
            try:
                body = json.loads(body)
            except ValueError:
                continue
        if isinstance(body, shape):
            return body
    raise Unread("shape")


def pages(call, server: str, tool: str, arguments: dict, next_of, start: dict | None = None):
    """Every page of a tool's answer: the same arguments again with what `next_of(page)` adds to them for the next one (a
    cursor, an offset), until it gives None. The same addition twice is an App going round in circles. `start` is such an
    addition, to go on from where an earlier read stopped."""
    seen, more = [], start or {}
    for _ in range(MOST_PAGES):
        answer = read_tool(call, server, tool, {**arguments, **more})
        yield answer
        more = next_of(answer)
        if more is None:
            return
        if more in seen:
            raise Unread("cursor")
        seen.append(more)
    raise Unread("pages")


def periods(today, days: int) -> dict[str, dict]:
    """The last `days` whole days, today left out as it is not over, and the `days` before them."""
    def day(back: int) -> str:
        return (today - timedelta(days=back)).isoformat()

    return {"current": {"since": day(days), "until": day(1)}, "previous": {"since": day(2 * days), "until": day(days + 1)}}


def days_in(span: dict) -> list[str]:
    """Every day of a period, both ends included."""
    since, until = date.fromisoformat(span["since"]), date.fromisoformat(span["until"])
    return [(since + timedelta(days=after)).isoformat() for after in range((until - since).days + 1)]


def other_days(name: str | None, here, span: dict) -> bool:
    """Whether days cut in the time zone called `name` are not the days cut in `here`."""
    def cut(zone) -> list[float]:
        days = [date.fromisoformat(day) for day in days_in(span)]
        return [datetime.combine(day, clock_time(), zone).timestamp() for day in [*days, days[-1] + timedelta(days=1)]]
    return name is None or cut(ZoneInfo(name)) != cut(here)


def by_day(rows: list | None, whole: bool, span: dict) -> list | None:
    """A value for each day of a period, from the rows an App gave. Apps leave a day with nothing out, so a day with no row
    is a zero, but only when the rows are the whole of the period's total: otherwise nobody knows which day is missing, and
    each day with no row is None, one that could not be read. Rows that name every day and are not the whole are none."""
    found = dict(rows or [])
    days = [found.get(day, 0 if whole else None) for day in days_in(span)]
    return days if whole or None in days and any(day is not None for day in days) else None


def by_channel(rows: list | None, whole: bool) -> list | None:
    """The channels with something in them, the most first, or None when they are not the whole of the period's total."""
    if not whole:
        return None
    named = [{"name": name, "value": value} for name, value in rows if Decimal(value)]
    return sorted(named, key=lambda one: (-Decimal(one["value"]), one["name"] is None, one["name"] or ""))


def plugin_data():
    """The plugin's own database in the profile whose scope is entered."""
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS app_readings (key TEXT PRIMARY KEY, at REAL NOT NULL, said TEXT NOT NULL)")
    return db


def zone_of(body) -> ZoneInfo | None:
    """The time zone a request names, None when it names none or one that is not known here."""
    name = body.get("zone") if isinstance(body, dict) else None
    try:
        return ZoneInfo(name) if isinstance(name, str) and name else None
    except (KeyError, ValueError, OSError):
        return None


def now(reader_zone: ZoneInfo | None = None):
    """The time it is in the entered profile's own time zone, as its Routines read it, or, when it has none set, in its
    reader's: the Engine's own clock is then UTC, whose midnight is not the Company's."""
    import hermes_time
    hermes_time.reset_cache()
    here = hermes_time.now()
    return here.astimezone(reader_zone) if reader_zone and hermes_time.get_timezone() is None else here


class Company:
    """One Company's reads of one App: `scope(profile)` enters a profile of the Engine, `holders` are its profiles that have
    the App on, `call` is the Engine's ``call_mcp`` with a time limit of its own, and `now()` the main profile's clock."""

    APP = ""

    def __init__(self, main: str, holders: list[str], scope, call, *, clock=time.time, now=now, seconds: float = SECONDS):
        self.main, self.holders, self.scope, self.call, self.clock, self.now = main, holders, scope, call, clock, now
        self.until = time.monotonic() + seconds

    def _left(self) -> float:
        """The seconds the request has left; Unread when there are none. Asked before a call of the App and before a save."""
        left = self.until - time.monotonic()
        if left <= 1:
            raise Unread("time")
        return left

    def _through(self, profile: str, read):
        """`read(call)` through one profile's sign-in. A fault met in the App's answer is a shape not known here: unread."""
        def call(server, tool, arguments):
            left = self._left()
            with self.scope(profile):
                return self.call(server, tool, arguments, min(CALL_SECONDS, left))
        try:
            return read(call)
        except (Unread, Refused):
            raise
        except Exception as error:
            raise Unread(type(error).__name__) from error

    def _through_any(self, first: str, read) -> dict:
        """`read(call, profile)` through the sign-in of `first`, then through the others, with whose it was."""
        for profile in sorted(self.holders, key=lambda name: name != first):
            try:
                return {**self._through(profile, lambda call: read(call, profile)), "profile": profile}  # noqa: B023
            except Unread as unread:
                logger.info("gtmworks: %s could not be read through %s: %s %s", self.APP, profile, unread, unread.said or "")
        raise Unread("app")

    @contextlib.contextmanager
    def _alone(self, what: str = ""):
        """Two people who open the page together ask the App once: the second is given what the first read. The charts and
        the campaigns (`what`) each wait on their own alone, so that a figure is never held up by them."""
        with _guard:
            lock = _locks.setdefault((f"{self.APP}{what}", self.main), threading.Lock())
        if not lock.acquire(timeout=max(0.0, self.until - time.monotonic())):
            raise Unread("busy")
        try:
            yield
        finally:
            lock.release()

    def _kept(self, key: str, asked: float, fresh: bool) -> dict | None:
        """A reading made since `asked`, or, unless a fresh one is wanted, one made shortly before."""
        with self.scope(self.main), contextlib.closing(plugin_data()) as db:
            row = db.execute("SELECT at, said FROM app_readings WHERE key = ?", (f"{self.APP}|{key}",)).fetchone()
        if row and (row[0] > asked or not fresh and asked - row[0] < KEPT_FOR):
            return {**json.loads(row[1]), "at": row[0]}
        return None

    def _kept_own(self, key: str, asked: float, fresh: bool = False) -> dict | None:
        """A reading is the sign-in's that made it: with the App off for that Agent since, it is not given again."""
        kept = self._kept(key, asked, fresh)
        return kept if kept and kept.get("profile") in self.holders else None

    def _keep(self, key: str, said: dict) -> dict:
        at = self.clock()
        with self.scope(self.main), contextlib.closing(plugin_data()) as db, db:
            db.execute("DELETE FROM app_readings WHERE at < ?", (at - KEPT_FOR,))
            db.execute("INSERT OR REPLACE INTO app_readings VALUES (?, ?, ?)", (f"{self.APP}|{key}", at, json.dumps(said)))
        return {**said, "at": at}


    def _parts(self, key: str, value: str, total, reads: dict) -> tuple[dict, dict[str, tuple]]:
        """A period's total, `total(asked, fresh)`, with what it is made of: for each of `reads`, the rows `read(total, asked,
        fresh)` gives (a day's or a channel's name and its value, None for one that could not be read) and whether they are
        the whole of the total. The total is the very reading the figure shows, kept a while, and the App may have
        changed since: when any rows are not the whole of it, all of it is read afresh once. Rows that still are not are
        kept too, so that the App is not asked again each time the page opens."""
        for again in (False, True):
            asked = self.clock()
            said = total(asked, again)
            parts, settled = {}, True
            for name, read in reads.items():
                rows, kept = None, self._kept(f"{key}|{name}|{said['at']}", asked, again)
                try:
                    rows = kept["rows"] if kept else read(said, asked, again)
                except Unread as unread:
                    logger.info("gtmworks: %s's %s could not be read: %s %s", self.APP, name, unread, unread.said or "")
                known = rows is not None and all(one is not None for _, one in rows)
                whole = known and sum(Decimal(one) for _, one in rows) == Decimal(said[value])
                if known and not kept and (whole or again):
                    self._keep(f"{key}|{name}|{said['at']}", {"rows": rows})
                parts[name], settled = (rows, whole), settled and (whole or not known or kept is not None)
            if settled:
                break
        return said, parts


def named(body) -> tuple[str, list[str]]:
    """The request's Company and profiles; ValueError when it names none, or something that is no profile's name."""
    main, profiles = (body.get("company"), body.get("profiles")) if isinstance(body, dict) else (None, None)
    if not isinstance(profiles, list) or len(profiles) > 200 or not all(isinstance(one, str) and PROFILE.match(one) for one in [main, *profiles]):
        raise ValueError("company and profiles")
    return main, list(dict.fromkeys([main, *profiles]))


def days_of(body: dict) -> int:
    if body.get("days") not in DAYS or isinstance(body.get("days"), bool):
        raise ValueError("days")
    return body["days"]


def app_call(ctx):
    """The Engine's ``call_mcp`` for the profile the caller is in. Hermes makes a plugin's call in the home its context was made
    for, whichever profile's scope it is called in (hermes_cli/plugins_context.py ``call_mcp``), and the routes and looks of
    this plugin run in the one gateway for every profile, on the context of the Engine's own."""
    def call(*args, **kwargs):
        from hermes_cli.plugins import get_plugin_manager
        return type(ctx)(ctx.manifest, get_plugin_manager()).call_mcp(*args, **kwargs)
    return call


def company(ctx, kind, main: str, profiles: list[str], until: float, reader_zone: ZoneInfo | None):
    """A Company, of the App class `kind`, in the gateway: its profiles that hold that App, each in its own scope."""
    from gateway.run import _profile_runtime_scope
    from . import apps
    homes = homes_of(main, profiles)
    holders = [name for name, home in homes.items() if home.is_dir() and kind.APP in apps.held(home)]
    return kind(main, holders, lambda name: _profile_runtime_scope(homes[name]), app_call(ctx), now=lambda: now(reader_zone),
                seconds=until - time.monotonic())


def homes_of(main: str, profiles: list[str]) -> dict[str, Path]:
    """Where the Engine keeps each of a Company's profiles; ValueError when there is no such Company here."""
    from hermes_cli.profiles import get_profile_dir
    homes = {name: Path(get_profile_dir(name)) for name in [main, *profiles]}
    if not homes[main].is_dir():
        raise ValueError("company")
    return homes


def serve(ctx, kind, routes: dict[str, str], answer) -> None:
    """Adds `routes` (path to act) to the gateway's listener for the App of `kind`, a Company class. `answer(body, act,
    company_of)` gives a route's answer, or raises ValueError when the request is not one it answers."""
    def answered(body, act: str, until: float) -> dict:
        return answer(body, act, lambda main, profiles: company(ctx, kind, main, profiles, until, zone_of(body)))
    listen(ctx, kind.APP, routes, answered)


def listen(ctx, name: str, routes: dict[str, str], answer, started=None) -> None:
    """Adds `routes` (path to act) to the gateway's listener, on threads of their own named by `name`: `answer(body, act, until)` gives
    a route's answer before that moment, or raises ValueError when the request is not one it answers. `started()` is called once the
    gateway has them."""
    def wire(app, adapter) -> None:
        import asyncio
        from concurrent.futures import ThreadPoolExecutor
        from aiohttp import web

        workers = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix=f"gtmworks-{name}")

        def route(act: str):
            async def handle(request):
                refused = adapter._check_auth(request)
                if refused is not None:
                    return refused
                until = time.monotonic() + SECONDS
                try:
                    body = await request.json()
                    return web.json_response(await asyncio.get_running_loop().run_in_executor(workers, answer, body, act, until))
                except ValueError as error:
                    return web.json_response({"detail": str(error)}, status=422)
            return handle

        for path, act in routes.items():
            app.router.add_post(path, route(act))
        if started:
            started()

    # The Engine wires one handler of a plugin a name (gateway/platforms/base.py _wire_plugin_handlers), so each has its own.
    wire.__qualname__ = f"{wire.__qualname__}.{name}"
    ctx.register_platform_handler("api_server", wire)
