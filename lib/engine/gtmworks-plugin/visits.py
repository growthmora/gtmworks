"""The visits and started checkouts of each campaign, read from a Company's connected Google Analytics app with no model
(#5160), for the campaigns table of the Numbers page, through app_read.py:

- ``POST /gtmworks/analytics/properties`` ``{company, profiles}``: the properties the app's sign-in sees, and the one in use;
- ``POST /gtmworks/analytics/properties/pick`` ``{company, profiles, property}``: the property that is the Company's;
- ``POST /gtmworks/analytics/campaigns`` ``{company, profiles, days}``: the last `days` whole days' visits and started
  checkouts by the campaign's id in the ads app, null for those with none.

A visit is a session. A started checkout is a session that holds Google Analytics' own ``begin_checkout`` event, however
often: the same count of sessions, over that event alone. A property that recorded no such event may not send it, which
``recorded`` says. The id is the link's own (``utm_id``), and gtmworks alone knows which campaign it names
(lib/numbers-table.mjs).

One sign-in often sees several businesses' properties. The only one there is is used unasked; of several none is read until
an Administrator picks one, kept in the main profile's plugin data as the ad accounts are (ad_spend.py).
"""
from __future__ import annotations

import contextlib
import logging
import re

from . import app_read
from .app_read import Unread, days_of, named, other_days, pages, periods, read_tool

APP = "google-analytics"
PROPERTIES_TOOL, REPORT_TOOL = app_read.READS[APP]
CAMPAIGN, VISITS, CHECKOUT = "sessionCampaignId", "sessions", "begin_checkout"
PAGE = 200
# A campaign's id in an ads app. The app writes "(not set)" for a visit with none, and a link may carry any text.
IDENT = re.compile(r"^[0-9]{1,32}$")
PROPERTY = re.compile(r"^properties/([0-9]{1,32})$")
# What the app says of a report whose rows are not all there.
NOT_WHOLE = ("data_loss_from_other_row", "subject_to_thresholding", "data_truncation_reasons")

logger = logging.getLogger(__name__)


def list_properties(call) -> list[dict]:
    """Every property the app's sign-in sees: ``{id, name, account}``."""
    found: dict[str, dict] = {}
    for account in read_tool(call, APP, PROPERTIES_TOOL, {}, list):
        held = account.get("property_summaries") if isinstance(account, dict) else None
        if not isinstance(held, list):
            raise Unread("account")
        for one in held:
            ident = PROPERTY.match(str(one.get("property"))) if isinstance(one, dict) else None
            if not ident:
                raise Unread("property")
            found[ident[1]] = {"id": ident[1], "name": str(one.get("display_name") or ident[1])[:200],
                               "account": str(account.get("display_name") or "")[:200]}
    return list(found.values())


def _value(row, header: str) -> str:
    values = row.get(header) if isinstance(row, dict) else None
    value = values[0].get("value") if isinstance(values, list) and len(values) == 1 and isinstance(values[0], dict) else None
    if not isinstance(value, str):
        raise Unread("row")
    return value


def sessions(call, ident: str, span: dict, event: str | None = None) -> tuple[dict, str | None]:
    """The sessions of whole days, both included, by the campaign's id (None for what is no id), those that hold `event` alone
    when it is given, and the time zone the property's days are cut in."""
    asked = {"property_id": ident, "date_ranges": [{"start_date": span["since"], "end_date": span["until"]}],
             "dimensions": [CAMPAIGN], "metrics": [VISITS], "order_bys": [{"dimension": {"dimension_name": CAMPAIGN}}], "limit": PAGE}
    if event:
        asked["dimension_filter"] = {"filter": {"field_name": "eventName", "string_filter": {
            "match_type": "EXACT", "value": event, "case_sensitive": True}}}
    found: dict[str | None, int] = {}
    seen, whole, zone = set(), 0, None

    def more(page: dict):
        return {"offset": len(seen)} if len(seen) < whole else None
    for page in pages(call, APP, REPORT_TOOL, asked, more):
        rows, whole, about = page.get("rows"), page.get("row_count"), page.get("metadata")
        if not isinstance(rows, list) or not isinstance(whole, int) or not isinstance(about, dict):
            raise Unread("report")
        if any(about.get(one) for one in NOT_WHOLE):
            raise Unread("left out")
        zone = about.get("time_zone") or zone
        before = len(seen)
        for row in rows:
            name, count = _value(row, "dimension_values"), _value(row, "metric_values")
            # A row twice is a list that moved while it was read.
            if not count.isascii() or not count.isdigit() or name in seen:
                raise Unread("row")
            seen.add(name)
            campaign = name if IDENT.match(name) else None
            found[campaign] = found.get(campaign, 0) + int(count)
        if len(seen) > whole or len(seen) == before and whole > before:
            raise Unread("rows")
    return found, zone


def _db():
    db = app_read.plugin_data()
    db.execute("CREATE TABLE IF NOT EXISTS analytics_property (app TEXT PRIMARY KEY, id TEXT NOT NULL, name TEXT NOT NULL, "
               "account TEXT NOT NULL, profile TEXT NOT NULL)")
    return db


def picked() -> dict | None:
    """The property picked for the Company whose main profile's scope is entered, with the profile that listed it."""
    with contextlib.closing(_db()) as db:
        row = db.execute("SELECT id, name, account, profile FROM analytics_property WHERE app = ?", (APP,)).fetchone()
    return dict(zip(("id", "name", "account", "profile"), row)) if row else None


def _keep_picked(one: dict) -> None:
    with contextlib.closing(_db()) as db, db:
        db.execute("INSERT OR REPLACE INTO analytics_property VALUES (?, ?, ?, ?, ?)", (APP, one["id"], one["name"], one["account"], one["profile"]))


class Company(app_read.Company):
    """One Company's property and its visits."""

    APP = APP

    def _listed(self) -> tuple[list[dict], bool]:
        """Every sign-in's properties together, and whether one of the sign-ins could not be read."""
        found: dict[str, dict] = {}
        read = 0
        for profile in self.holders:
            try:
                for one in self._through(profile, list_properties):
                    found.setdefault(one["id"], {**one, "profile": profile})
                read += 1
            except Unread as unread:
                logger.info("gtmworks: the analytics properties could not be read through %s: %s", profile, unread)
        if not read:
            raise Unread("app")
        return list(found.values()), read < len(self.holders)

    def _in_use(self) -> dict | None:
        """The property picked, or else the only one there is; None when there are several. With a sign-in that could not be
        read nobody knows whether there is one alone."""
        with self.scope(self.main):
            chosen = picked()
        if chosen:
            return chosen
        kept = self._kept_own("only", self.clock())
        if kept:
            return kept
        listed, partial = self._listed()
        if len(listed) > 1:
            return None
        if partial or not listed:
            raise Unread("properties")
        return self._keep("only", listed[0])

    def properties(self) -> dict:
        """The properties to pick from, and the one in use. One picked before that no sign-in lists now is still there."""
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            chosen = picked()
        try:
            listed, partial = self._listed()
        except Unread:
            return {"state": "unread"}
        if chosen and all(one["id"] != chosen["id"] for one in listed):
            listed.append(chosen)
        only = listed[0]["id"] if len(listed) == 1 and not partial else None
        return {"state": "read", "partial": partial, "picked": chosen["id"] if chosen else only,
                "properties": [{name: one[name] for name in ("id", "name", "account")} for one in listed]}

    def pick(self, ident: str) -> dict:
        """The Company's property replaced by one that is listed now."""
        if not self.holders:
            return {"state": "no_app"}
        try:
            listed, _ = self._listed()
            one = next((one for one in listed if one["id"] == ident), None)
            if one is None:
                return {"state": "unknown"}
            self._left()
        except Unread:
            return {"state": "unread"}
        with self.scope(self.main):
            _keep_picked(one)
        return {"state": "saved"}

    def campaigns(self, days: int) -> dict:
        """The visits and started checkouts of each campaign's id. ``zones`` is the property's time zone when it cuts its days
        elsewhere than the Company's midnight, None when it is not one known here."""
        return self._visited(lambda today: periods(today, days)["current"])

    def over(self, span: dict) -> dict:
        """The visits of any days, as ``campaigns`` gives a period's: a figure's window (#5940)."""
        said = self._visited(lambda _today: span)
        return {**said, "count": sum(row["visits"] for row in said["rows"])} if said["state"] == "read" else said

    def _visited(self, span_of) -> dict:
        asked = self.clock()
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            now = self.now()
        span = span_of(now.date())
        try:
            with self._alone():
                one = self._in_use()
                if one is None:
                    return {"state": "pick"}
                read = self._campaigns(one, span, asked)
        except Unread as unread:
            logger.info("gtmworks: the visits could not be read: %s", unread)
            return {"state": "unread"}
        zone = read["zone"]
        try:
            zones = [zone] if other_days(zone, now.tzinfo, span) else []
        except (KeyError, ValueError, OSError):
            zones = [None]
        return {"state": "read", "app": APP, **span, "at": read["at"], "recorded": read["recorded"], "rows": read["rows"], "zones": zones}

    def _campaigns(self, one: dict, span: dict, asked: float) -> dict:
        key = "|".join(["campaigns", one["id"], span["since"], span["until"]])

        def read(call, _profile) -> dict:
            visits, zone = sessions(call, one["id"], span)
            started, _ = sessions(call, one["id"], span, CHECKOUT)
            return {"zone": zone, "recorded": bool(started), "rows": [
                {"id": ident, "visits": visits.get(ident, 0), "checkout": started.get(ident, 0)} for ident in dict.fromkeys([*visits, *started])]}
        return self._kept_own(key, asked) or self._keep(key, self._through_any(one["profile"], read))


def answer(body, act: str, company_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `company_of(main, profiles)` is a Company."""
    main, profiles = named(body)
    if act == "properties":
        return company_of(main, profiles).properties()
    if act == "pick":
        ident = body.get("property")
        if not isinstance(ident, str) or not IDENT.match(ident):
            raise ValueError("property")
        return company_of(main, profiles).pick(ident)
    days = days_of(body)
    return company_of(main, profiles).campaigns(days)


ROUTES = {"/gtmworks/analytics/properties": "properties", "/gtmworks/analytics/properties/pick": "pick",
          "/gtmworks/analytics/campaigns": "campaigns"}


def register(ctx) -> None:
    app_read.serve(ctx, Company, ROUTES, answer)
