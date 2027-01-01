"""Saved figures and Targets (figures.py, #5940) on the gateway's own listener, whose process holds the Apps' connections, and the watch
that reads them with nobody asking:

- ``POST /gtmworks/figures`` ``{company, profiles, zone, fresh}``: what the Numbers page shows; ``fresh`` is a figure asked again now;
- ``POST /gtmworks/figures/agent`` ``{company, profiles, zone, by, do, ...}``: an act of the Agents' tool, `by` its profile. There is no
  act here that switches a figure on, puts a correction in place, sets a Target or names who looks after one;
- ``POST /gtmworks/figures/press`` ``{company, profiles, zone, press, do, ...}``: an Administrator's press, `press` its id in gtmworks.

gtmworks alone knows whose the profiles are and who may press (app/api/numbers/figures, app/api/agent-figures).
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time
from zoneinfo import ZoneInfo

from . import app_read, figure_five, figure_store as store
from .app_read import PROFILE, Unread, named, zone_of
from .figure_ask import engine_ask
from .figures import Company, Refused

# A figure is read within ten minutes of when it is due. Its App is asked once a day for it (figures.py ``watch``).
WATCH_SECONDS = 600
WATCH_TIME = 240.0
MAIN = re.compile(r"^co-[0-9a-f]{32}$")
PRESS = re.compile(r"^[0-9a-f-]{36}$")

logger = logging.getLogger(__name__)


def zone_kept(scope, main: str, asked: ZoneInfo | None) -> ZoneInfo | None:
    """The time zone of a Company whose main Agent has none set: that of the first person who opened its figures. A window has one pair of
    midnights for the page, the Agents and the watch, whoever asks."""
    with scope(main), store.opened() as db:
        return zone_of(store.one(db, "SELECT zone FROM figure_company")) or asked


def engine(ctx, main: str, profiles: list[str], until: float, asked: ZoneInfo | None) -> Company:
    """A Company's figures in the gateway."""
    from gateway.run import _profile_runtime_scope
    from . import apps
    homes = app_read.homes_of(main, profiles)
    zone = zone_kept(lambda name: _profile_runtime_scope(homes[name]), main, asked)
    there = [name for name, home in homes.items() if home.is_dir()]
    return Company(main, there, lambda name: _profile_runtime_scope(homes[name]), engine_ask, figure_five.engine(ctx, main, profiles, until, zone),
                   lambda profile: apps.held(homes[profile]), now=lambda: app_read.now(zone), seconds=until - time.monotonic())


def remember(company: Company, zone: ZoneInfo | None) -> None:
    """Whose figures these are, for the watch, and the first time zone a person's request named."""
    with company._db() as db:
        before = store.one(db, "SELECT profiles, zone FROM figure_company")
        now = {"profiles": json.dumps(company.profiles), "zone": before and before["zone"] or (zone.key if zone else None)}
        if before != now:
            store.put(db, "figure_company", one=1, **now)


def act(company: Company, body: dict, kind: str) -> dict:
    do = body.get("do")
    if kind == "page":
        return company.page(body.get("fresh") if isinstance(body.get("fresh"), str) else None)
    if kind == "agent":
        by, name = body.get("by"), body.get("figure")
        if by not in company.profiles:
            raise ValueError("by")
        if do == "read":
            before = body.get("before")
            return company.told(name if isinstance(name, str) else None, 30 if body.get("days") == 30 else 7, before if isinstance(before, int) else None)
        done = {"propose": lambda: company.propose(by, body), "check": lambda: company.check(by, name, body), "doubt": lambda: company.doubt(by, name, body),
                "correct": lambda: company.correct(by, name, body)}.get(do)
        if not done:
            raise Refused("person_only")
        return {"state": "done", "figure": done()}
    press, key, version = body.get("press"), body.get("key"), body.get("version")
    if not isinstance(press, str) or not PRESS.match(press) or not isinstance(key, str):
        raise ValueError("press")
    if do in ("switch_on", "put_in_place", "take_off") and isinstance(version, int):
        return company.take_off(press, key, version) if do == "take_off" else company.place(press, key, version, do == "put_in_place")
    if do == "target":
        return company.set_target(press, key, body.get("window"), body.get("number"), body.get("unit"), body.get("only") is True)
    if do == "looks_after" and isinstance(body.get("profile"), str) and PROFILE.match(body["profile"]):
        return company.set_care(press, key, body["profile"])
    raise ValueError("do")


def answer(body, kind: str, company_of) -> dict:
    """One route's answer; `company_of(main, profiles, zone)` is a Company."""
    main, profiles = named(body)
    zone = zone_of(body)
    try:
        company = company_of(main, profiles, zone)
        remember(company, zone)
        return act(company, body, kind)
    except Refused as refused:
        return refused.answer
    except Unread:
        return {"state": "unread"}


def watch(mains: list[str], company_of) -> None:
    """One round over the Companies this gateway serves whose figures were ever asked for. `company_of` enters none that is not."""
    for main in mains:
        try:
            company_of(main).watch()
        except LookupError:
            continue
        except Exception as error:  # noqa: BLE001 - one Company's failure is not another's; it is looked at again in ten minutes
            logger.warning("gtmworks: the figures of %s could not be watched: %s", main, type(error).__name__)


ROUTES = {"/gtmworks/figures": "page", "/gtmworks/figures/agent": "agent", "/gtmworks/figures/press": "press"}


def register(ctx) -> None:
    def remembered(main: str) -> Company:
        """A Company as gtmworks last named it; LookupError when it never did."""
        from gateway.run import _profile_runtime_scope
        with _profile_runtime_scope(app_read.homes_of(main, [])[main]), store.opened() as db:
            kept = store.one(db, "SELECT profiles, zone FROM figure_company")
        if not kept:
            raise LookupError(main)
        return engine(ctx, main, json.loads(kept["profiles"]), time.monotonic() + WATCH_TIME, zone_of(kept))

    def keep_watch() -> None:
        from gateway.run import _gateway_runner_ref, _multiplex_profile_homes
        while True:
            time.sleep(WATCH_SECONDS)
            try:
                watch([str(name) for name, _home in _multiplex_profile_homes(getattr(_gateway_runner_ref(), "config", None)) if MAIN.match(str(name))], remembered)
            except Exception as error:  # noqa: BLE001 - looked at again in ten minutes
                logger.warning("gtmworks: the figures could not be watched: %s", type(error).__name__)

    def started() -> None:
        threading.Thread(target=keep_watch, daemon=True, name="gtmworks-figures-watch").start()

    app_read.listen(ctx, "figures", ROUTES, lambda body, kind, until: answer(body, kind, lambda main, profiles, zone: engine(ctx, main, profiles, until, zone)), started)
