"""What a Company spent on ads, read from its connected Meta Ads app with no model (#4198), for the Numbers page, through
app_read.py:

- ``POST /gtmworks/ad-accounts`` ``{company, profiles}``: the ad accounts the app's sign-in sees, and those picked;
- ``POST /gtmworks/ad-accounts/pick`` ``{company, profiles, accounts, was}``: the accounts that are the Company's. ``was`` is
  those its writer was shown as picked: what they ticked and unticked is what changes, and another person's stay;
- ``POST /gtmworks/ad-spend`` ``{company, profiles, days, fresh}``: what they spent in the last `days` whole days and in
  as many days before those;
- ``POST /gtmworks/ad-spend/charts`` ``{company, profiles, days}``: the same period's spend by day and by channel (#4201);
- ``POST /gtmworks/ad-campaigns`` ``{company, profiles, days}``: what each campaign spent in the last `days` (#4200);
- ``POST /gtmworks/ad-campaigns/ads`` ``{company, profiles, days, campaign}``: what each ad of the campaigns of that name did.

The app's sign-in is one profile's own (ADR 0016), and two Agents may hold two sign-ins that see different accounts, so the
list is every sign-in's together, and an account is read through the profile that listed it, then through the others. The
picked accounts and each one's last readings are kept in the main profile's plugin data. A read that ran out of time kept
what it read, the pages of an account's campaigns included, so trying again goes on from there.

Campaigns are added to their account's own total and ads to their campaigns', and what the parts leave out (something the
app no longer lists) is ``other``, never dropped. Parts that come to more than their whole are not its parts: unread.
"""
from __future__ import annotations

import contextlib
import hashlib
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
GONE = {"field": "effective_status", "operator": "IN", "value": ["ARCHIVED", "DELETED"]}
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


def _rows(call, account: dict, level: str, span: dict, conversation: str, field: str = "amount_spent", **more) -> list[dict]:
    """Every row of one account at a level over whole days, both included, as the app gives it."""
    return [row for page, _ in _row_pages(call, account, level, span, conversation, field, **more) for row in page]


def _row_pages(call, account: dict, level: str, span: dict, conversation: str, field: str = "amount_spent", start: dict | None = None, **more):
    """Those rows a page at a time, each with what asks for the next one, None on the last.

    The app leaves ``amount_spent`` out when nothing was spent, and also when it no longer knows the field, which it then
    names in ``additional_info``, as it does when it cut the rows: zero is only the first, with the row there to say it."""
    asked = {"ad_account_id": account["id"], "level": level, "fields": ["id", "name", field],
             "time_range": json.dumps({"since": span["since"], "until": span["until"]}), "include_additional_context": False,
             "client_conversation_id": conversation, **more}
    for answer in pages(call, APP, ENTITIES_TOOL, asked, _next_entities, start):
        if answer.get("additional_info"):
            raise Unread("left out")
        try:
            page = json.loads(answer.get("ad_entities"))
        except (TypeError, ValueError):
            raise Unread("entities") from None
        if not isinstance(page, list):
            raise Unread("entities")
        if not all(isinstance(row, dict) and isinstance(row.get("id"), str) and row["id"] for row in page):
            raise Unread("row")
        yield page, _next_entities(answer)


def _entities(call, account: dict, level: str, span: dict, conversation: str, **more) -> list[dict]:
    """Those rows as ``{id, name, currency, value}``, the amount in the currency's own major units."""
    return [_entity(row, account) for row in _rows(call, account, level, span, conversation, **more)]


def _entity(row: dict, account: dict) -> dict:
    found = {"id": row["id"], "name": row.get("name"), "currency": account["currency"], "value": "0"}
    if "amount_spent" in row:
        spent = row["amount_spent"]
        value, unit = (spent.get("value"), spent.get("unit")) if isinstance(spent, dict) else (None, None)
        if not isinstance(value, str) or not AMOUNT.match(value) or not isinstance(unit, str) or not CURRENCY.match(unit):
            raise Unread("amount")
        found |= {"currency": unit, "value": value}
    return found


def account_spend(call, account: dict, span: dict, conversation: str) -> dict:
    """One account's spend: ``{currency, value}``."""
    rows = _entities(call, account, "ad_account", span, conversation)
    if len(rows) != 1 or rows[0]["id"] != account["id"]:
        raise Unread("row")
    return {"currency": rows[0]["currency"], "value": rows[0]["value"]}


def parts_spend(call, account: dict, level: str, span: dict, conversation: str, within: tuple[dict, ...] = (), far: dict | None = None) -> list[dict]:
    """Every campaign or ad of one account. The app lists an archived one only when asked for by its status, whatever it
    spent, and says nothing of what it left out, so each list is read twice. `far` is how far an earlier read of the same got
    (``{lists, after, rows}``: the lists it ended, where the next goes on, what it found), and is moved on with each page."""
    far = {} if far is None else far
    lists = ((), (GONE,))
    while (at := far.get("lists", 0)) < len(lists):
        filtering = [*within, *lists[at]]
        for page, after in _row_pages(call, account, level, span, conversation, start=far.get("after"), limit=PAGE,
                                      **({"filtering": filtering} if filtering else {})):
            rows = {row["id"]: _entity(row, account) for row in page}
            if not all(isinstance(row["name"], str) for row in rows.values()):
                raise Unread("name")
            far.update(rows={**far.get("rows", {}), **rows}, after=after, lists=at if after else at + 1)
    return list(far.get("rows", {}).values())


def beyond(whole: list[dict], parts: list[dict]) -> list[dict]:
    """What a whole spent that its listed parts do not, one amount a currency; less than none when they come to more."""
    left: dict[str, Decimal] = {}
    for sign, rows in ((1, whole), (-1, parts)):
        for one in rows:
            left[one["currency"]] = left.get(one["currency"], Decimal(0)) + sign * Decimal(one["value"])
    return [{"currency": currency, "value": format(value, "f")} for currency, value in left.items() if value]


def _others(left: list[dict]) -> list[dict]:
    if any(Decimal(one["value"]) < 0 for one in left):
        raise Unread("more than the whole")
    return left


def _parts_of(call, account: dict, span: dict, conversation: str, **more) -> list[dict]:
    """The account's own rows, one a day or a channel as `more` asks."""
    rows = _rows(call, account, "ad_account", span, conversation, **more)
    if any(row["id"] != account["id"] for row in rows):
        raise Unread("row")
    return rows


def _within(row: dict, account: dict, said: dict) -> str:
    """What one of those rows spent, in the currency of `said`, the account's own total."""
    found = _entity(row, account)
    if found["currency"] != said["currency"] and Decimal(found["value"]):
        raise Unread("currency")
    return found["value"]


def account_days(call, account: dict, said: dict, span: dict, conversation: str) -> list[list]:
    """One account's spend on each day the app gives, None for a day whose amount is not one."""
    days = {}
    for row in _parts_of(call, account, span, conversation, time_increment="1"):
        day = row.get("date_start")
        if not isinstance(day, str) or day != row.get("date_stop") or not span["since"] <= day <= span["until"] or day in days:
            raise Unread("day")
        try:
            days[day] = _within(row, account, said)
        except Unread:
            days[day] = None
    return [[day, value] for day, value in days.items()]


def account_channels(call, account: dict, said: dict, span: dict, conversation: str) -> list[list]:
    """One account's spend on each channel the app gives, None as the name of what it names no channel for. What the
    channels are short of `said`, the account's own total, is spend with no channel, while it is no more than SHORT of it."""
    channels: dict = {}
    for row in _parts_of(call, account, span, conversation, breakdowns=[CHANNEL]):
        name = row.get(CHANNEL)
        if not isinstance(name, str) or not name:
            raise Unread("channel")
        name = None if name == NO_CHANNEL else name
        channels[name] = channels.get(name, Decimal(0)) + Decimal(_within(row, account, said))
    total = Decimal(said["value"])
    # Channels over the total have nothing to be put under, so they are not the whole of it (none were seen).
    short = total - sum(channels.values())
    if 0 < short <= total * SHORT:
        channels[None] = channels.get(None, Decimal(0)) + short
    return [[name, format(value, "f")] for name, value in channels.items()]


def account_zone(call, account: dict, span: dict, conversation: str) -> str:
    """The time zone the account's days are cut in."""
    rows = _parts_of(call, account, span, conversation, field="timezone_name")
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


def _keep_picked(accounts: list[dict], taken_off: list[str] | None) -> None:
    """`accounts` picked and those of `taken_off` no more, or every other one with None."""
    with contextlib.closing(_db()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        off = [(row[0],) for row in db.execute("SELECT id FROM ad_accounts WHERE app = ?", (APP,))] if taken_off is None else [(one,) for one in taken_off]
        db.executemany(f"DELETE FROM ad_accounts WHERE app = '{APP}' AND id = ?", [*off, *[(one["id"],) for one in accounts]])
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

    def pick(self, ids: list[str], was: list[str] | None = None) -> dict:
        """The Company's accounts replaced by `ids`, each one that can be read now or was picked before; none takes them
        all off. With `was`, those its writer was shown as picked, only what they changed of them changes."""
        chosen, taken_off = [], None
        if was is not None:
            ids, taken_off = [one for one in ids if one not in was], [one for one in was if one not in ids]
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
            _keep_picked(chosen, taken_off)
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
        key = _key(account, span)
        return self._kept_own(key, asked, fresh) or self._keep(
            key, self._through_any(account, lambda call, _: account_spend(call, account, span, conversation)))

    def _kept_own(self, key: str, asked: float, fresh: bool = False) -> dict | None:
        """A reading is the sign-in's that made it: with the App off for that Agent since, it is not given again."""
        kept = self._kept(key, asked, fresh)
        return kept if kept and kept.get("profile") in self.holders else None

    def _through_any(self, account: dict, read) -> dict:
        """`read(call, profile)` through the sign-in that listed the account, then through the others, with whose it was."""
        for profile in sorted(self.holders, key=lambda name: name != account["profile"]):
            try:
                return {**self._through(profile, lambda call: read(call, profile)), "profile": profile}  # noqa: B023
            except Unread as unread:
                logger.info("gtmworks: an ad account could not be read through %s: %s", profile, unread)
        raise Unread("app")

    def _on_from(self, key: str, profile: str, read) -> dict:
        """`read(far, conversation)`'s rows, going on from where an earlier read of `key` through the same sign-in ran out of
        time: an account of thousands of campaigns takes more pages than one request has time for. How far it got is kept a
        while, and dropped when a read that went on from it gets no further."""
        key = f"far|{key}|{profile}"
        kept = self._kept(key, self.clock(), False) or {}
        far = kept.get("far") or {}
        conversation, was = kept.get("conversation") or _conversation(), json.dumps(far)
        try:
            return {"rows": read(far, conversation)}
        finally:
            if json.dumps(far) != was:
                self._keep(key, {"far": far, "conversation": conversation})
            elif far.get("lists") != 2:
                self._keep(key, {})

    def _over_picked(self, days: int, read, what: str = "") -> dict:
        """`read(accounts, span, asked)` over the last `days`, with the state of an answer about the picked accounts. `what` is
        whose turn it waits for."""
        asked = self.clock()
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            accounts, today = picked(), self.now().date()
        if not accounts:
            return {"state": "pick"}
        span = periods(today, days)["current"]
        try:
            with self._alone(what):
                return {"state": "read", "app": APP, **span, **read(accounts, span, asked)}
        except Unread as unread:
            logger.info("gtmworks: the%s spend of the picked accounts could not be read: %s", what, unread)
            return {"state": "unread"}

    def charts(self, days: int) -> dict:
        """The spend of the last `days` whole days by day and by channel, each the whole of the figure `spend` gives and
        read through the sign-in that gave it. ``zones`` are the time zones that cut the accounts' days elsewhere than the
        Company's midnight, None for one that could not be read."""
        def read(accounts, span, _asked):
            conversation = _conversation()

            def through(account, of):
                return lambda said, *_: self._through(said["profile"], lambda call: of(call, account, said, span, conversation))
            made, zones = [], []
            for account in accounts:
                said, parts = self._parts(
                    _key(account, span), "value", lambda asked, fresh: self._account(account, span, asked, fresh, conversation),  # noqa: B023
                    {"days": through(account, account_days), "channels": through(account, account_channels)})
                made.append((said["at"], (said["currency"], said["value"], by_day(*parts["days"], span), by_channel(*parts["channels"]))))
                zones.append(self._zone(account, said["profile"], span, conversation))
            with self.scope(self.main):
                here = self.now().tzinfo
            return {"spend": {"state": "read", "at": min(at for at, _ in made), "series": series([one for _, one in made]),
                              "zones": [zone for zone in dict.fromkeys(zones) if other_days(zone, here, span)]}}
        return self._over_picked(days, read, " charts")

    def _zone(self, account: dict, profile: str, span: dict, conversation: str) -> str | None:
        """The account's time zone, None when it could not be read or is not one known here. It is asked for by itself, so
        that an app that no longer knows the field still gives the spend."""
        key = f"{account['id']}|zone"
        kept = self._kept(key, self.clock(), False)
        if kept:
            return kept["zone"]
        try:
            name = self._through(profile, lambda call: account_zone(call, account, span, conversation))
            ZoneInfo(name)
        except (Unread, KeyError, ValueError, OSError) as error:
            logger.info("gtmworks: an ad account's time zone could not be read: %s", error)
            return None
        return self._keep(key, {"zone": name})["zone"]

    def _account_campaigns(self, account: dict, span: dict, asked: float, conversation: str, again: bool = False) -> dict:
        """One account's campaigns, with what it spent beyond them. They are given again only while no newer total of the
        account is kept, and a total they do not come to is read again, so they always add up to the one that is kept."""
        key = f"campaigns|{_key(account, span)}"
        whole, kept = self._account(account, span, asked, False, conversation), self._kept_own(key, asked)
        if kept and kept["at"] >= whole["at"] and not again:
            return kept
        made = self._through_any(account, lambda call, profile: self._on_from(
            key, profile, lambda far, own: parts_spend(call, account, "campaign", span, own, far=far)))
        if beyond([whole], made["rows"]):
            whole = self._account(account, span, self.clock(), True, conversation)
        self._keep(f"far|{key}|{made['profile']}", {})
        return self._keep(key, {**made, "other": _others(beyond([whole], made["rows"]))})

    def campaigns(self, days: int) -> dict:
        """What each campaign spent, those of one name together."""
        def read(accounts, span, asked):
            conversation = _conversation()
            readings = [self._account_campaigns(one, span, asked, conversation) for one in accounts]
            by_name: dict[str, list[dict]] = {}
            for row in (row for one in readings for row in one["rows"]):
                by_name.setdefault(row["name"], []).append(row)
            return {"at": min(one["at"] for one in readings), "rows": [{"campaign": name, "spend": total(rows)} for name, rows in by_name.items()],
                    "other": total([row for one in readings for row in one["other"]])}
        return self._over_picked(days, read, " campaigns")

    def ads(self, days: int, campaign: str) -> dict:
        """What each ad of the campaigns of one name spent, and what those campaigns spent beyond them."""
        def read(accounts, span, asked):
            conversation = _conversation()
            readings = []
            for account in accounts:
                within = self._account_campaigns(account, span, asked, conversation)
                own = [row for row in within["rows"] if row["name"] == campaign]
                if not own:
                    continue
                ids = sorted(row["id"] for row in own)
                key = "|".join(["ads", _key(account, span), hashlib.sha256(json.dumps(ids).encode()).hexdigest()])
                kept = self._kept_own(key, asked)
                if not kept or kept["at"] < within["at"]:
                    made = self._through_any(account, lambda call, _: {"rows": parts_spend(
                        call, account, "ad", span, conversation, ({"field": "campaign.id", "operator": "IN", "value": ids},))})
                    if any(Decimal(one["value"]) < 0 for one in beyond(own, made["rows"])):
                        # The campaigns were read a while ago; the app may have counted more for them since.
                        within = self._account_campaigns(account, span, asked, conversation, again=True)
                        own = [row for row in within["rows"] if row["id"] in ids]
                    kept = self._keep(key, {**made, "other": _others(beyond(own, made["rows"]))})
                readings.append(kept)
            if not readings:
                raise Unread("campaign")
            return {"at": min(one["at"] for one in readings), "ads": [row for one in readings for row in one["rows"]],
                    "other": total([row for one in readings for row in one["other"]])}
        return self._over_picked(days, read, " campaigns")


def _key(account: dict, span: dict) -> str:
    return "|".join([account["id"], span["since"], span["until"]])


def answer(body, act: str, company_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `company_of(main, profiles)` is a Company."""
    main, profiles = named(body)
    if act == "accounts":
        return company_of(main, profiles).accounts()
    if act == "pick":
        ids, was = body.get("accounts"), body.get("was")
        for listed in (ids, [] if was is None else was):
            if not isinstance(listed, list) or len(listed) > 500 or not all(isinstance(one, str) and ACCOUNT.match(one) for one in listed):
                raise ValueError("accounts")
        return company_of(main, profiles).pick(ids, was)
    days = days_of(body)
    if act == "charts":
        return company_of(main, profiles).charts(days)
    if act == "campaigns":
        return company_of(main, profiles).campaigns(days)
    if act == "ads":
        campaign = body.get("campaign")
        if not isinstance(campaign, str) or len(campaign) > 1000:
            raise ValueError("campaign")
        return company_of(main, profiles).ads(days, campaign)
    return company_of(main, profiles).spend(days, body.get("fresh") is True)


ROUTES = {"/gtmworks/ad-accounts": "accounts", "/gtmworks/ad-accounts/pick": "pick", "/gtmworks/ad-spend": "spend",
          "/gtmworks/ad-spend/charts": "charts",
          "/gtmworks/ad-campaigns": "campaigns", "/gtmworks/ad-campaigns/ads": "ads"}


def register(ctx) -> None:
    app_read.serve(ctx, Company, ROUTES, answer)
