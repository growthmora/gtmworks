"""What a Company spent on ads, read from its connected Meta Ads app with no model (#4198), for the Numbers page, through
app_read.py:

- ``POST /gtmworks/ad-accounts`` ``{company, profiles}``: the ad accounts the app's sign-in sees, and those picked;
- ``POST /gtmworks/ad-accounts/pick`` ``{company, profiles, accounts}``: the accounts that are the Company's, replaced;
- ``POST /gtmworks/ad-spend`` ``{company, profiles, days, fresh}``: what they spent in the last `days` whole days and in
  as many days before those;
- ``POST /gtmworks/ad-spend/charts`` ``{company, profiles, days}``: the same period's spend by day and by channel (#4201).

The app's sign-in is one profile's own (ADR 0016), and two Agents may hold two sign-ins that see different accounts, so the
list is every sign-in's together, and an account is read through the profile that listed it, then through the others. The
picked accounts and each one's last readings are kept in the main profile's plugin data. A read that ran out of time kept
what it read, so trying again goes on from there.
"""
from __future__ import annotations

import contextlib
import json
import logging
import re
import secrets
import string
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from . import app_read
from .app_read import CURRENCY, Unread, by_channel, by_day, days_in, days_of, named, pages, periods

APP = "meta-ads"
ACCOUNTS_TOOL, ENTITIES_TOOL = app_read.READS[APP]
# Small enough for a page to stay under the Engine's 64 KB cap on a plugin's result.
PAGE = 25
ACCOUNT = re.compile(r"^[0-9]{1,32}$")
# The app's own split of the spend by where the ads were shown, and its word for spend it has no place for.
CHANNEL, NO_CHANNEL = "publisher_platform", "unknown"
# The split may be a hair short of the account's own total: up to 0.70 in seven months was seen, under one in a million.
SHORT = Decimal("0.001")
AMOUNT = re.compile(r"^[0-9]{1,18}(\.[0-9]{1,6})?$")

logger = logging.getLogger(__name__)


def _conversation() -> str:
    """The id the app asks for on every call: 20 random letters and digits, one for all the calls of a read."""
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(20))


def _cursor(cursor):
    """The next page's argument from the cursor a page gives, or None on the last one."""
    if cursor is None:
        return None
    if not isinstance(cursor, str) or not cursor:
        raise Unread("cursor")
    return {"cursor": cursor}


def list_accounts(call) -> list[dict]:
    """Every ad account the app's sign-in sees: ``{id, name, business, currency, usable, reason}``."""
    found: dict[str, dict] = {}
    asked = {"limit": PAGE, "client_conversation_id": _conversation()}
    for answer in pages(call, APP, ACCOUNTS_TOOL, asked, lambda page: _cursor(page.get("next_cursor"))):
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
    return _cursor(after.get("next_cursor")) if after else None


def _entity_rows(call, account: dict, since: str, until: str, conversation: str, field: str = "amount_spent", **more) -> list[dict]:
    """The account's own rows over whole days, both included: one, or with `more` one a day or a channel.

    The app leaves ``amount_spent`` out when nothing was spent, and also when it no longer knows the field, which it then
    names in ``additional_info``, as it does when it cut the rows: zero is only the first."""
    asked = {"ad_account_id": account["id"], "level": "ad_account", "fields": ["id", "name", field],
             "time_range": json.dumps({"since": since, "until": until}), "include_additional_context": False,
             "client_conversation_id": conversation, **more}
    rows = []
    for answer in pages(call, APP, ENTITIES_TOOL, asked, _next_entities):
        if answer.get("additional_info"):
            raise Unread("left out")
        try:
            page = json.loads(answer.get("ad_entities"))
        except (TypeError, ValueError):
            raise Unread("entities") from None
        if not isinstance(page, list):
            raise Unread("entities")
        rows += page
    if not all(isinstance(row, dict) and row.get("id") == account["id"] for row in rows):
        raise Unread("row")
    return rows


def _amount(row: dict, currency: str) -> tuple[str, Decimal]:
    """What a row spent, in the currency's own major units; nothing, in `currency`, when it has no amount."""
    if "amount_spent" not in row:
        return currency, Decimal(0)
    spent = row["amount_spent"]
    value, unit = (spent.get("value"), spent.get("unit")) if isinstance(spent, dict) else (None, None)
    if not isinstance(value, str) or not AMOUNT.match(value) or not isinstance(unit, str) or not CURRENCY.match(unit):
        raise Unread("amount")
    return unit, Decimal(value)


def account_spend(call, account: dict, since: str, until: str, conversation: str) -> tuple[str, Decimal]:
    """One account's spend: its currency and amount."""
    rows = _entity_rows(call, account, since, until, conversation)
    if len(rows) != 1:
        raise Unread("row")
    return _amount(rows[0], account["currency"])


def _part(row: dict, currency: str) -> str:
    """What one day or channel spent, in the account's currency."""
    unit, value = _amount(row, currency)
    if unit != currency:
        raise Unread("currency")
    return format(value, "f")


def account_days(call, account: dict, currency: str, since: str, until: str, conversation: str) -> list[list]:
    """One account's spend on each day the app gives, None for a day whose amount is not one."""
    days = {}
    for row in _entity_rows(call, account, since, until, conversation, time_increment="1"):
        day = row.get("date_start")
        if not isinstance(day, str) or day != row.get("date_stop") or not since <= day <= until or day in days:
            raise Unread("day")
        try:
            days[day] = _part(row, currency)
        except Unread:
            days[day] = None
    return [[day, value] for day, value in days.items()]


def account_channels(call, account: dict, said: dict, since: str, until: str, conversation: str) -> list[list]:
    """One account's spend on each channel the app gives, None as the name of what it names no channel for. What the
    channels are short of `said`, the account's own total, is spend with no channel, while it is no more than SHORT of it."""
    channels: dict = {}
    for row in _entity_rows(call, account, since, until, conversation, breakdowns=[CHANNEL]):
        name = row.get(CHANNEL)
        if not isinstance(name, str) or not name:
            raise Unread("channel")
        name = None if name == NO_CHANNEL else name
        channels[name] = channels.get(name, Decimal(0)) + Decimal(_part(row, said["currency"]))
    total = Decimal(said["value"])
    # Channels over the total have nothing to be put under, so they are not the whole of it (none were seen).
    short = total - sum(channels.values())
    if 0 < short <= total * SHORT:
        channels[None] = channels.get(None, Decimal(0)) + short
    return [[name, format(value, "f")] for name, value in channels.items()]


def account_zone(call, account: dict, since: str, until: str, conversation: str) -> str:
    """The time zone the account's days are cut in."""
    rows = _entity_rows(call, account, since, until, conversation, "timezone_name")
    name = rows[0].get("timezone_name") if len(rows) == 1 else None
    if not isinstance(name, str):
        raise Unread("timezone")
    return name


def other_days(name: str | None, here, span: dict) -> bool:
    """Whether days cut in the time zone called `name` are not the days cut in `here`."""
    def cut(zone) -> list[float]:
        days = [date.fromisoformat(day) for day in days_in(span)]
        return [datetime.combine(day, time(), zone).timestamp() for day in [*days, days[-1] + timedelta(days=1)]]
    return name is None or cut(ZoneInfo(name)) != cut(here)


def total(readings: list[dict]) -> list[dict]:
    """What the accounts spent together, one amount a currency."""
    sums: dict[str, Decimal] = {}
    for one in readings:
        sums[one["currency"]] = sums.get(one["currency"], Decimal(0)) + Decimal(one["value"])
    return [{"currency": currency, "value": format(value, "f")} for currency, value in sums.items()]


def series(accounts: list[tuple[str, str, list | None, list | None]]) -> list[dict]:
    """Every account's `(currency, total, days, channels)` as one chart a currency. A day one account could not give is no day of
    its currency's chart, and one account's missing days or channels leave its currency without them."""
    made = []
    for currency in dict.fromkeys(one[0] for one in accounts):
        totals, days, channels = zip(*[one[1:] for one in accounts if one[0] == currency])
        added = None if None in days else [None if None in day else format(sum(map(Decimal, day)), "f") for day in zip(*days)]
        sums: dict = {}
        for one in (channel for each in channels if each for channel in each):
            sums[one["name"]] = sums.get(one["name"], Decimal(0)) + Decimal(one["value"])
        made.append({"unit": currency, "total": format(sum(map(Decimal, totals)), "f"), "days": added if added and any(day is not None for day in added) else None,
                     "channels": None if None in channels else by_channel([[name, format(value, "f")] for name, value in sums.items()], True)})
    return made


def _db():
    db = app_read.plugin_data()
    db.execute("CREATE TABLE IF NOT EXISTS ad_accounts (app TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, "
               "currency TEXT NOT NULL, profile TEXT NOT NULL, PRIMARY KEY (app, id))")
    return db


def picked() -> list[dict]:
    """The accounts picked for the Company whose main profile's scope is entered, each with the profile that listed it."""
    with contextlib.closing(_db()) as db:
        return [{"id": row[0], "name": row[1], "currency": row[2], "profile": row[3]}
                for row in db.execute("SELECT id, name, currency, profile FROM ad_accounts WHERE app = ? ORDER BY name, id", (APP,))]


def _keep_picked(accounts: list[dict]) -> None:
    with contextlib.closing(_db()) as db, db:
        db.execute("DELETE FROM ad_accounts WHERE app = ?", (APP,))
        db.executemany("INSERT INTO ad_accounts VALUES (?, ?, ?, ?, ?)",
                       [(APP, one["id"], one["name"], one["currency"], one["profile"]) for one in accounts])


class Company(app_read.Company):
    """One Company's ad accounts and their spend."""

    APP = APP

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
            today = self.now().date()
        if not accounts:
            return {"state": "pick"}
        try:
            with self._alone():
                return {"state": "read", "app": APP, **{name: {**span, **self._period(accounts, span, asked, fresh)}
                                                        for name, span in periods(today, days).items()}}
        except Unread:
            return {"state": "unread"}

    def _period(self, accounts: list[dict], span: dict, asked: float, fresh: bool) -> dict:
        conversation = _conversation()
        try:
            readings = [self._account(one, span, asked, fresh, conversation) for one in accounts]
        except Unread:
            return {"state": "unread"}
        # The oldest reading of the sum: nothing in it is older than it says.
        return {"state": "read", "at": min(one["at"] for one in readings), "spend": total(readings)}

    def _account(self, account: dict, span: dict, asked: float, fresh: bool, conversation: str) -> dict:
        key = "|".join([account["id"], span["since"], span["until"]])
        kept = self._kept(key, asked, fresh)
        # A reading is the sign-in's that made it: with the App off for that Agent since, it is not given again.
        if kept and kept.get("profile") in self.holders:
            return kept
        for profile in sorted(self.holders, key=lambda name: name != account["profile"]):
            try:
                currency, value = self._through(
                    profile, lambda call: account_spend(call, account, span["since"], span["until"], conversation))
            except Unread as unread:
                logger.info("gtmworks: an ad account's spend could not be read through %s: %s", profile, unread)
                continue
            return self._keep(key, {"currency": currency, "value": format(value, "f"), "profile": profile})
        raise Unread("app")

    def charts(self, days: int) -> dict:
        """The spend of the last `days` whole days by day and by channel, each the whole of the figure `spend` gives and
        read through the sign-in that gave it. ``zones`` are the time zones that cut the accounts' days elsewhere than the
        Company's midnight, None for one that could not be read."""
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            accounts = picked()
            here = self.now()
        span = periods(here.date(), days)["current"]
        if not accounts:
            return {"state": "pick"}
        conversation = _conversation()

        def account_charts(account: dict) -> tuple[float, tuple, str | None]:
            whole = (span["since"], span["until"], conversation)
            total, parts = self._parts(
                "|".join([account["id"], *whole[:2]]), "value", lambda asked, fresh: self._account(account, span, asked, fresh, conversation),
                {"days": lambda said, *_: self._through(said["profile"], lambda call: account_days(call, account, said["currency"], *whole)),
                 "channels": lambda said, *_: self._through(said["profile"], lambda call: account_channels(call, account, said, *whole))})
            return total["at"], (total["currency"], total["value"], by_day(*parts["days"], span), by_channel(*parts["channels"])), self._zone(account, total["profile"], whole)
        try:
            with self._alone(" charts"):
                read = [account_charts(one) for one in accounts]
        except Unread:
            return {"state": "unread"}
        zones = [zone for zone in dict.fromkeys(zone for *_, zone in read) if other_days(zone, here.tzinfo, span)]
        return {"state": "read", "app": APP, **span,
                "spend": {"state": "read", "at": min(at for at, *_ in read), "series": series([one for _, one, _ in read]), "zones": zones}}

    def _zone(self, account: dict, profile: str, whole: tuple) -> str | None:
        """The account's time zone, None when it could not be read or is not one known here. It is asked for by itself, so
        that an app that no longer knows the field still gives the spend."""
        key = f"{account['id']}|zone"
        kept = self._kept(key, self.clock(), False)
        if kept:
            return kept["zone"]
        try:
            name = self._through(profile, lambda call: account_zone(call, account, *whole))
            ZoneInfo(name)
        except (Unread, KeyError, ValueError, OSError) as error:
            logger.info("gtmworks: an ad account's time zone could not be read: %s", error)
            return None
        return self._keep(key, {"zone": name})["zone"]


def answer(body, act: str, company_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `company_of(main, profiles)` is a Company."""
    main, profiles = named(body)
    if act == "accounts":
        return company_of(main, profiles).accounts()
    if act == "pick":
        ids = body.get("accounts")
        if not isinstance(ids, list) or len(ids) > 500 or not all(isinstance(one, str) and ACCOUNT.match(one) for one in ids):
            raise ValueError("accounts")
        return company_of(main, profiles).pick(ids)
    days = days_of(body)
    if act == "charts":
        return company_of(main, profiles).charts(days)
    return company_of(main, profiles).spend(days, body.get("fresh") is True)


ROUTES = {"/gtmworks/ad-accounts": "accounts", "/gtmworks/ad-accounts/pick": "pick", "/gtmworks/ad-spend": "spend",
          "/gtmworks/ad-spend/charts": "charts"}


def register(ctx) -> None:
    app_read.serve(ctx, Company, ROUTES, answer)
