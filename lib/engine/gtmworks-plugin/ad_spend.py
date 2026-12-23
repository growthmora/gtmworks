"""What a Company spent on ads, read from its connected Meta Ads app with no model (#4198), for the Numbers page.

The app's connection lives in the gateway's process, so the reads are routes on the gateway's own listener, added with the
Engine's ``register_platform_handler`` and calling the app through ``ctx.call_mcp`` (docs/engine-probes/app-read.md):

- ``POST /gtmworks/ad-accounts`` ``{company, profiles}``: the ad accounts the app's sign-in sees, and those picked;
- ``POST /gtmworks/ad-accounts/pick`` ``{company, profiles, accounts}``: the accounts that are the Company's, replaced;
- ``POST /gtmworks/ad-spend`` ``{company, profiles, days, fresh}``: what they spent in the last `days` whole days and in
  as many days before those.

``company`` is the Company's main profile and ``profiles`` its Agents' profiles, both named by gtmworks, which alone knows
whose they are and which Role may ask (app/api/numbers). The app's sign-in is one profile's own (ADR 0016), and two Agents
may hold two sign-ins that see different accounts, so the list is every sign-in's together, and an account is read through
the profile that listed it, then through the others. The picked accounts and each one's last readings are kept in the main
profile's plugin data, so no Company reads another's; gtmworks's database holds neither (ADR 0039). A read that ran out of
time kept what it read, so trying again goes on from there.

The Engine's allowlist (scripts/engine-managed.yml ``mcp_allowlist``) names servers, not tools, so the tools that may be
called are READS below, checked before every call. What the app answers beside the figures, its ``next_actions`` included,
is never read or followed.

It leans on private names of the Engine, which docs/engine-probes/app-read/run.sh runs again at each bump of the pin: the
listener's ``_check_auth`` and ``gateway.run._profile_runtime_scope``.

A figure is whole or it is not shown: an app that fails, is signed out, answers with a cut result or in a shape not known
here, for any one account, makes the whole period unread. Amounts are added per currency and never across two.
"""
from __future__ import annotations

import json
import logging
import re
import secrets
import string
import threading
import time
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

NAME = "gtmworks"
APP = "meta-ads"
ACCOUNTS_TOOL = "ads_get_ad_accounts"
ENTITIES_TOOL = "ads_get_ad_entities"
# Every tool this path may call, by app. A tool that writes or spends is never added here.
READS = {APP: (ACCOUNTS_TOOL, ENTITIES_TOOL)}
DAYS = (7, 30)
# A reading is given again for this long before the app is asked again.
KEPT_FOR = 15 * 60
# One request's whole time from when it arrived, its wait for a worker included; gtmworks waits a little longer
# (lib/engine/ad-spend.mjs), so nothing is read or saved for a caller already told that it was not.
SECONDS = 50.0
CALL_SECONDS = 30.0
# Small enough for a page to stay under the Engine's 64 KB cap on a plugin's result.
PAGE = 25
MOST_PAGES = 200
# The routes' own threads. A request that waits on a slow App holds one of these for up to SECONDS, never one of the
# gateway's own, which its Agents' work needs.
WORKERS = 4
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
ACCOUNT = re.compile(r"^[0-9]{1,32}$")
CURRENCY = re.compile(r"^[A-Z]{3}$")
AMOUNT = re.compile(r"^[0-9]{1,18}(\.[0-9]{1,6})?$")

logger = logging.getLogger(__name__)
_guard = threading.Lock()
_locks: dict[str, threading.Lock] = {}


class Unread(Exception):
    """The app did not give the figure whole."""


class Refused(Exception):
    """A tool that is not in READS."""


def read_tool(call, server: str, tool: str, arguments: dict) -> dict:
    """One allowed read tool's answer as an object. `call(server, tool, arguments)` is the Engine's ``call_mcp``."""
    if tool not in READS.get(server, ()):
        raise Refused(f"{server}/{tool}")
    try:
        said = call(server, tool, arguments)
    except Exception as error:
        logger.warning("gtmworks: %s/%s could not be called: %s", server, tool, type(error).__name__)
        raise Unread("call") from error
    if not isinstance(said, dict) or said.get("ok") is not True or said.get("truncated"):
        raise Unread("answer")
    for body in (said.get("structuredContent"), said.get("result")):
        if isinstance(body, str):
            try:
                body = json.loads(body)
            except ValueError:
                continue
        if isinstance(body, dict):
            return body
    raise Unread("shape")


def _conversation() -> str:
    """The id the app asks for on every call: 20 random letters and digits, one for all the calls of a read."""
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(20))


def _pages(call, tool: str, arguments: dict, next_of):
    """Every page of a tool's answer: the same arguments again with the cursor each page gives, until one gives none."""
    seen, cursor = set(), None
    for _ in range(MOST_PAGES):
        answer = read_tool(call, APP, tool, {**arguments, **({"cursor": cursor} if cursor else {})})
        yield answer
        cursor = next_of(answer)
        if cursor is None:
            return
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            raise Unread("cursor")
        seen.add(cursor)
    raise Unread("pages")


def list_accounts(call) -> list[dict]:
    """Every ad account the app's sign-in sees: ``{id, name, business, currency, usable, reason}``."""
    found: dict[str, dict] = {}
    asked = {"limit": PAGE, "client_conversation_id": _conversation()}
    for answer in _pages(call, ACCOUNTS_TOOL, asked, lambda page: page.get("next_cursor")):
        rows = answer.get("ad_accounts")
        if not isinstance(rows, list):
            raise Unread("accounts")
        for row in rows:
            ident = row.get("ad_account_id") if isinstance(row, dict) else None
            currency = row.get("currency") if isinstance(row, dict) else None
            if not isinstance(ident, str) or not ACCOUNT.match(ident) or not isinstance(currency, str) or not CURRENCY.match(currency):
                raise Unread("account")
            usable = row.get("is_ads_mcp_enabled") is True and row.get("is_queryable") is True
            reason = row.get("is_ads_mcp_disabled_reason") or row.get("not_queryable_reason")
            found[ident] = {"id": ident, "name": str(row.get("ad_account_name") or ident)[:200],
                            "business": str(row.get("business_name") or "")[:200], "currency": currency, "usable": usable,
                            "reason": None if usable or not reason else str(reason)[:300]}
    return list(found.values())


def _next_entities(page: dict):
    after = page.get("pagination")
    if after is not None and not isinstance(after, dict):
        raise Unread("pagination")
    return after.get("next_cursor") if after else None


def account_spend(call, account: dict, since: str, until: str, conversation: str) -> tuple[str, Decimal]:
    """One account's spend over whole days, both included: its currency and amount, in the currency's own major units.

    The app leaves ``amount_spent`` out when nothing was spent, and also when it no longer knows the field, which it then
    names in ``additional_info``: zero is only the first, with the account's own row there to say it."""
    asked = {"ad_account_id": account["id"], "level": "ad_account", "fields": ["id", "name", "amount_spent"],
             "time_range": json.dumps({"since": since, "until": until}), "include_additional_context": False,
             "client_conversation_id": conversation}
    rows = []
    for answer in _pages(call, ENTITIES_TOOL, asked, _next_entities):
        if answer.get("additional_info"):
            raise Unread("left out")
        try:
            page = json.loads(answer.get("ad_entities"))
        except (TypeError, ValueError):
            raise Unread("entities") from None
        if not isinstance(page, list):
            raise Unread("entities")
        rows += page
    if len(rows) != 1 or not isinstance(rows[0], dict) or rows[0].get("id") != account["id"]:
        raise Unread("row")
    if "amount_spent" not in rows[0]:
        return account["currency"], Decimal(0)
    spent = rows[0]["amount_spent"]
    value, unit = (spent.get("value"), spent.get("unit")) if isinstance(spent, dict) else (None, None)
    if not isinstance(value, str) or not AMOUNT.match(value) or not isinstance(unit, str) or not CURRENCY.match(unit):
        raise Unread("amount")
    return unit, Decimal(value)


def total(readings: list[dict]) -> list[dict]:
    """What the accounts spent together, one amount a currency."""
    sums: dict[str, Decimal] = {}
    for one in readings:
        sums[one["currency"]] = sums.get(one["currency"], Decimal(0)) + Decimal(one["value"])
    return [{"currency": currency, "value": format(value, "f")} for currency, value in sums.items()]


def periods(today, days: int) -> dict[str, dict]:
    """The last `days` whole days, today left out as it is not over, and the `days` before them."""
    def day(back: int) -> str:
        return (today - timedelta(days=back)).isoformat()

    return {"current": {"since": day(days), "until": day(1)}, "previous": {"since": day(2 * days), "until": day(days + 1)}}


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS ad_accounts (app TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, "
               "currency TEXT NOT NULL, profile TEXT NOT NULL, PRIMARY KEY (app, id))")
    db.execute("CREATE TABLE IF NOT EXISTS ad_account_readings (key TEXT PRIMARY KEY, at REAL NOT NULL, currency TEXT NOT NULL, "
               "value TEXT NOT NULL, profile TEXT NOT NULL)")
    return db


def picked() -> list[dict]:
    """The accounts picked for the Company whose main profile's scope is entered, each with the profile that listed it."""
    db = _db()
    try:
        return [{"id": row[0], "name": row[1], "currency": row[2], "profile": row[3]}
                for row in db.execute("SELECT id, name, currency, profile FROM ad_accounts WHERE app = ? ORDER BY name, id", (APP,))]
    finally:
        db.close()


def _keep_picked(accounts: list[dict]) -> None:
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM ad_accounts WHERE app = ?", (APP,))
            db.executemany("INSERT INTO ad_accounts VALUES (?, ?, ?, ?, ?)",
                           [(APP, one["id"], one["name"], one["currency"], one["profile"]) for one in accounts])
    finally:
        db.close()


def _kept(key: str) -> dict | None:
    db = _db()
    try:
        row = db.execute("SELECT at, currency, value, profile FROM ad_account_readings WHERE key = ?", (key,)).fetchone()
        return {"at": row[0], "currency": row[1], "value": row[2], "profile": row[3]} if row else None
    finally:
        db.close()


def _keep(key: str, reading: dict) -> None:
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM ad_account_readings WHERE at < ?", (reading["at"] - KEPT_FOR,))
            db.execute("INSERT OR REPLACE INTO ad_account_readings VALUES (?, ?, ?, ?, ?)",
                       (key, reading["at"], reading["currency"], reading["value"], reading["profile"]))
    finally:
        db.close()


class Company:
    """One Company's reads: `scope(profile)` enters a profile of the Engine, `holders` are its profiles that have the app
    on, `call` is the Engine's ``call_mcp`` with a time limit of its own, and `until` is when the request's time is over
    (``time.monotonic``)."""

    def __init__(self, main: str, holders: list[str], scope, call, *, clock=time.time, today=None, until: float):
        self.main, self.holders, self.scope, self.call, self.clock, self.today = main, holders, scope, call, clock, today
        self.until = until

    def _left(self) -> float:
        left = self.until - time.monotonic()
        if left <= 1:
            raise Unread("time")
        return left

    def _through(self, profile: str, read):
        """`read(call)` through one profile's sign-in. A fault met in the app's answer is a shape not known here: unread."""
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

    def _listed(self) -> tuple[list[dict], bool]:
        """Every sign-in's accounts together, and whether one of the sign-ins could not be read."""
        found: dict[str, dict] = {}
        read = 0
        for profile in self.holders:
            try:
                for one in self._through(profile, list_accounts):
                    if one["id"] not in found or one["usable"] and not found[one["id"]]["usable"]:
                        found[one["id"]] = {**one, "profile": profile}
                read += 1
            except Unread as unread:
                logger.info("gtmworks: the ad accounts could not be read through %s: %s", profile, unread)
        if not read:
            raise Unread("app")
        return list(found.values()), read < len(self.holders)

    def accounts(self) -> dict:
        """The accounts to pick from. One picked before that no sign-in lists now is still there, so that saving the list
        again takes it off only when a person does."""
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            chosen = picked()
        try:
            listed, partial = self._listed()
        except Unread:
            return {"state": "unread"}
        known = {one["id"] for one in listed}
        gone = [{**one, "business": "", "usable": False, "reason": None} for one in chosen if one["id"] not in known]
        return {"state": "read", "partial": partial, "accounts": listed + gone, "picked": [one["id"] for one in chosen]}

    def pick(self, ids: list[str]) -> dict:
        """The Company's accounts replaced by `ids`, each one that can be read now or was picked before; none takes them
        all off."""
        chosen = []
        if ids:
            read = self.accounts()
            if read["state"] != "read":
                return read
            allowed = {one["id"]: one for one in read["accounts"] if one["usable"] or one["id"] in read["picked"]}
            if any(ident not in allowed for ident in ids):
                return {"state": "unknown"}
            chosen = [allowed[ident] for ident in dict.fromkeys(ids)]
        try:
            self._left()
        except Unread:
            return {"state": "unread"}
        with self.scope(self.main):
            _keep_picked(chosen)
        return {"state": "saved"}

    def spend(self, days: int, fresh: bool) -> dict:
        asked = self.clock()
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            accounts = picked()
            today = self.today() if self.today else _today()
        if not accounts:
            return {"state": "pick"}
        with _guard:
            lock = _locks.setdefault(self.main, threading.Lock())
        # Two people who open the page together ask the app once: the second is given what the first read.
        if not lock.acquire(timeout=max(0.0, self.until - time.monotonic())):
            return {"state": "unread"}
        try:
            return {"state": "read", "app": APP, **{name: {**span, **self._period(accounts, span, asked, fresh)}
                                                    for name, span in periods(today, days).items()}}
        finally:
            lock.release()

    def _period(self, accounts: list[dict], span: dict, asked: float, fresh: bool) -> dict:
        conversation = _conversation()
        try:
            readings = [self._account(one, span, asked, fresh, conversation) for one in accounts]
        except Unread:
            return {"state": "unread"}
        # The oldest reading of the sum: nothing in it is older than it says.
        return {"state": "read", "at": min(one["at"] for one in readings), "spend": total(readings)}

    def _account(self, account: dict, span: dict, asked: float, fresh: bool, conversation: str) -> dict:
        key = "|".join([APP, account["id"], span["since"], span["until"]])
        with self.scope(self.main):
            kept = _kept(key)
        # A reading is the sign-in's that made it: with the App off for that Agent since, it is not given again.
        if kept and kept["profile"] in self.holders and (kept["at"] > asked or not fresh and asked - kept["at"] < KEPT_FOR):
            return kept
        for profile in sorted(self.holders, key=lambda name: name != account["profile"]):
            try:
                currency, value = self._through(
                    profile, lambda call: account_spend(call, account, span["since"], span["until"], conversation))
            except Unread as unread:
                logger.info("gtmworks: an ad account's spend could not be read through %s: %s", profile, unread)
                continue
            reading = {"at": self.clock(), "currency": currency, "value": format(value, "f"), "profile": profile}
            with self.scope(self.main):
                _keep(key, reading)
            return reading
        raise Unread("app")


def _today():
    """The day it is in the main profile's own time zone, as its Routines read it."""
    import hermes_time
    hermes_time.reset_cache()
    return hermes_time.now().date()


def _named(body) -> tuple[str, list[str]]:
    main, profiles = (body.get("company"), body.get("profiles")) if isinstance(body, dict) else (None, None)
    if not isinstance(profiles, list) or len(profiles) > 200 or not all(isinstance(one, str) and PROFILE.match(one) for one in [main, *profiles]):
        raise ValueError("company and profiles")
    return main, list(dict.fromkeys([main, *profiles]))


def answer(body, act: str, company_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `company_of(main, profiles)` is a Company."""
    main, profiles = _named(body)
    if act == "accounts":
        return company_of(main, profiles).accounts()
    if act == "pick":
        ids = body.get("accounts")
        if not isinstance(ids, list) or len(ids) > 500 or not all(isinstance(one, str) and ACCOUNT.match(one) for one in ids):
            raise ValueError("accounts")
        return company_of(main, profiles).pick(ids)
    if body.get("days") not in DAYS or isinstance(body.get("days"), bool):
        raise ValueError("days")
    return company_of(main, profiles).spend(body["days"], body.get("fresh") is True)


ROUTES = {"/gtmworks/ad-accounts": "accounts", "/gtmworks/ad-accounts/pick": "pick", "/gtmworks/ad-spend": "spend"}


def register(ctx) -> None:
    from . import apps

    def company_of(main: str, profiles: list[str], until: float) -> Company:
        from gateway.run import _profile_runtime_scope
        from hermes_cli.profiles import get_profile_dir
        homes = {name: Path(get_profile_dir(name)) for name in profiles}
        if not homes[main].is_dir():
            raise ValueError("company")
        holders = [name for name, home in homes.items() if home.is_dir() and APP in apps.held(home)]
        return Company(main, holders, lambda name: _profile_runtime_scope(homes[name]), ctx.call_mcp, until=until)

    def wire(app, adapter) -> None:
        import asyncio
        from concurrent.futures import ThreadPoolExecutor
        from aiohttp import web

        workers = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="gtmworks-ad-spend")

        def route(act: str):
            async def handle(request):
                refused = adapter._check_auth(request)
                if refused is not None:
                    return refused
                until = time.monotonic() + SECONDS
                try:
                    body = await request.json()
                    return web.json_response(await asyncio.get_running_loop().run_in_executor(
                        workers, answer, body, act, lambda main, profiles: company_of(main, profiles, until)))
                except ValueError as error:
                    return web.json_response({"detail": str(error)}, status=422)
            return handle

        for path, act in ROUTES.items():
            app.router.add_post(path, route(act))

    ctx.register_platform_handler("api_server", wire)
