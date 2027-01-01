"""A Company's leads, sales and revenue, read from its connected Odoo app with no model (#4199), for the Numbers page, through
app_read.py:

- ``POST /gtmworks/sales`` ``{company, profiles, days, fresh}``: what was sold, for how much, and how many leads came in, in
  the last `days` whole days and in as many days before those, with the rule they were counted by;
- ``POST /gtmworks/sales/charts`` ``{company, profiles, days}``: the same sales and leads of the last `days` by day and by channel
  (#4201);
- ``POST /gtmworks/sales/campaigns`` ``{company, profiles, days}``: the same of the last `days`, for each campaign (#4200);
- ``POST /gtmworks/sales/rule`` ``{company, profiles, sales, leads, was}``: the rule replaced, once Odoo has counted by it.
  ``sales`` is ``{filter, date}`` and ``leads`` ``{filter}``; null for either is the rule a Company starts with. ``was`` is
  the rule its writer was shown: a part they left as it was stays as it is now, and one that another person changed since
  is not written over but answered as ``changed`` with the rule there is.

Every total is Odoo's own: ``aggregate_records`` counts and adds inside Odoo and answers one row a currency, so no order is
read and none is missed. An order's amount is its total, tax included, in its own currency. A period's campaigns are those
same orders and leads in Odoo's own groups, so what they come to is kept as the period's total, and the two never differ.

A Company starts with confirmed orders on their order date, and every lead, a lost one included, on the day it was made. A
rule is an Odoo filter on ``sale.order``, with the field whose date an order counts on, and one on ``crm.lead``. Either may
reach a related record by a dotted name. When the date is on a record an order may have several of (a payment, an invoice):

- the filter's conditions on that record, and on each one on the way to it, hold on one and the same record as the date, so
  a draft payment made today never lets an order paid last month count today;
- a condition that mixes that record with the order in one ``|`` is refused, as its date could not be held to it;
- the order counts once, on the first such date, so an order paid in two parts is one sale.

Days are the main profile's own, cut at its midnight, or at its reader's while it has no time zone set (app_read.py ``now``);
Odoo keeps its times in UTC. The rule is kept in the main profile's
plugin data, with the profile whose sign-in counted by it: two Agents' Odoo users may be shown different records, so every
figure is read through that one sign-in while it holds the App, and never through another when it fails.
"""
from __future__ import annotations

import ast
import contextlib
import hashlib
import json
import logging
import math
import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from . import app_read
from .app_read import CURRENCY, Unread, by_channel, by_day, days_in, days_of, named, pages, periods, read_tool

APP = "odoo"
TOTALS_TOOL, FIELDS_TOOL = "aggregate_records", "get_fields"
ORDERS, LEADS, CAMPAIGNS = "sale.order", "crm.lead", "utm.campaign"
AMOUNT = "amount_total:sum"
# The channel a lead or an order came through, as Odoo's own links and forms record it (its UTM source).
CHANNEL = "source_id"
# What a saved rule is counted over at once.
TRIED_DAYS = 30
MOST_TEXT = 2000
PATH = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,99}(\.[A-Za-z_][A-Za-z0-9_]{0,99}){0,4}$")
# `path` is the date field's way from an order: each name, and whether it leads to several records.
FIRST_SALES = {"filter": [["state", "in", ["sale", "done"]]], "path": [["date_order", False]], "type": "datetime"}
# mcp-server-odoo answers for Odoo under this name; anything else is the Engine's own word that the App was not reached.
TOOL_SAID = re.compile(r"^Error executing tool \w+: ")
NOT_REACHED = ("connection error", "could not verify access", "not authenticated", "authentication failed", "cannot connect", "request timed out")
ERROR_NAME = re.compile(r"^(Odoo error: )?([A-Za-z_][\w.]*(Error|Exception|Warning): )?")

logger = logging.getLogger(__name__)


class Wrong(app_read.Refused):
    """A rule that cannot be used: ``why`` is not_filter, mixed, no_field, not_date or odoo (its own words in ``said``)."""

    def __init__(self, why: str, **more):
        super().__init__(why)
        self.answer = {"why": why, **more}


def _plain(value):
    """A filter's value as JSON holds it; ValueError for what no filter has (a set, bytes, an infinite number)."""
    if isinstance(value, (list, tuple)):
        return [_plain(one) for one in value]
    if value is None or isinstance(value, (str, bool, int)) or isinstance(value, float) and math.isfinite(value):
        return value
    raise ValueError("value")


def filter_of(text: str) -> list:
    """An Odoo filter from its text, as JSON or as Odoo's own screens write it, whole: each ``|``, ``&`` and ``!`` has its
    conditions, so a date added after it is always asked too."""
    try:
        try:
            read = json.loads(text)
        except ValueError:
            read = ast.literal_eval(text.strip())
        read = _plain(read)
        if not isinstance(read, list):
            raise ValueError("list")
        _whole(read)
        return read
    except (ValueError, SyntaxError, TypeError, RecursionError, MemoryError):
        raise Wrong("not_filter") from None


def _whole(terms: list) -> None:
    at = 0
    while at < len(terms):
        at = _end(terms, at)


def _end(terms: list, at: int) -> int:
    """Where the expression that starts at `at` ends; ValueError when it is not whole."""
    need = 1
    while need:
        if at >= len(terms):
            raise ValueError("unfinished")
        term = terms[at]
        if isinstance(term, list):
            if len(term) != 3 or not isinstance(term[0], (str, int)) or not isinstance(term[1], str):
                raise ValueError("condition")
            if term[1] in ("any", "not any") and isinstance(term[2], list):
                _whole(term[2])
            need -= 1
        elif term in ("|", "&"):
            need += 1
        elif term != "!":
            raise ValueError("term")
        at += 1
    return at


def _expressions(terms: list) -> list[list]:
    """The parts of a filter that all have to hold."""
    parts, at = [], 0
    while at < len(terms):
        if terms[at] == "&":
            at += 1
            continue
        end = _end(terms, at)
        parts.append(terms[at:end])
        at = end
    return parts


def _on_record(part: list, holder: str) -> list | None:
    """A part of a filter as conditions of the record at `holder` itself, when all of it is about that record."""
    if len(part) == 1 and part[0][0] == holder and part[0][1] == "any" and isinstance(part[0][2], list):
        return part[0][2]
    if "!" in part or not all(term in ("|", "&") or isinstance(term[0], str) and term[0].startswith(holder + ".") for term in part):
        return None
    return [term if isinstance(term, str) else [term[0][len(holder) + 1:], *term[1:]] for term in part]


def _dated(names: list[str], terms: list, dates: list[tuple[str, str]]) -> tuple[list, list]:
    """`terms` with the date reached by `names` held to `dates`: what is asked of this record itself, and what of the one
    record on the way to the date, each condition about a record on that way held on that very record. One expression about
    both cannot be split so, and is refused: its date would be free of it. A ``!`` about the record stays an order's: none."""
    if len(names) == 1:
        return terms, [[names[0], how, when] for how, when in dates]
    here, there = [], []
    for part in _expressions(terms):
        own = _on_record(part, names[0])
        if own is None:
            about = [isinstance(term[0], str) and term[0].partition(".")[0] == names[0] for term in part if isinstance(term, list)]
            if any(about) and not all(about):
                raise Wrong("mixed")
            here += part
        else:
            there += own
    return here, [[names[0], "any", [one for half in _dated(names[1:], there, dates) for one in half]]]


def counted(rule: dict, start: str, end: str) -> list:
    """The filter of what a rule counts from `start` up to, and not including, `end`."""
    names = [name for name, _ in rule["path"]]
    if not any(several for _, several in rule["path"]):
        field = ".".join(names)
        return [*rule["filter"], [field, ">=", start], [field, "<", end]]
    here, [within] = _dated(names, rule["filter"], [(">=", start), ("<", end)])
    _, [before] = _dated(names, rule["filter"], [("<", start)])
    return [*here, within, [before[0], "not any", before[2]]]


def edge(day: str, kind: str, zone, after: int = 0) -> str:
    """The start of a day, `after` days later, as Odoo writes it: the day of a date, or its midnight here in UTC."""
    start = date.fromisoformat(day) + timedelta(days=after)
    if kind == "date":
        return start.isoformat()
    return datetime.combine(start, time(), zone).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def date_field(call, path: str) -> dict:
    """The field an order counts on: its way from an order and whether it is a date or a time."""
    if not PATH.match(path):
        raise Wrong("no_field", field=path[:200])
    model, way = ORDERS, []
    names = path.split(".")
    for at, name in enumerate(names):
        said = read_tool(call, APP, FIELDS_TOOL, {"model": model, "field_names": [name], "attributes": ["type", "relation", "searchable"]})
        fields = said.get("fields")
        if not isinstance(fields, list):
            raise Unread("fields")
        found = next((one for one in fields if isinstance(one, dict) and one.get("name") == name), None)
        if found is None:
            raise Wrong("no_field", field=path)
        kind, model = found.get("type"), found.get("relation")
        way.append([name, kind in ("one2many", "many2many")])
        if at == len(names) - 1:
            if kind not in ("date", "datetime") or found.get("searchable") is False:
                raise Wrong("not_date", field=path)
            return {"path": way, "type": kind}
        if kind not in ("many2one", "one2many", "many2many") or not isinstance(model, str):
            raise Wrong("no_field", field=path)
    raise Unread("path")


def _groups(call, asked: dict):
    """Every row of Odoo's own grouping."""
    offset = 0

    def more(page: dict):
        nonlocal offset
        if not page.get("has_more"):
            return None
        offset += len(page["groups"])
        return {"offset": offset}

    for page in pages(call, APP, TOTALS_TOOL, {"limit": 100, **asked}, more):
        groups = page.get("groups")
        if not isinstance(groups, list) or not all(isinstance(one, dict) for one in groups):
            raise Unread("groups")
        yield from groups


def _count(group: dict) -> int:
    count = group.get("__count")
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise Unread("count")
    return count


def _sold(groups: list[dict]) -> dict:
    """The orders of these rows and what they come to, one amount a currency."""
    count, sums = 0, {}
    for group in groups:
        unit, amount = group.get("currency_id"), group.get(AMOUNT)
        currency = unit[1] if isinstance(unit, (list, tuple)) and len(unit) == 2 else None
        if not isinstance(currency, str) or not CURRENCY.match(currency):
            raise Unread("currency")
        if not isinstance(amount, (int, float)) or isinstance(amount, bool) or not math.isfinite(amount):
            raise Unread("amount")
        count += _count(group)
        # Odoo adds in binary, so a sum may carry a stray last digit; no currency has more than four.
        sums[currency] = sums.get(currency, Decimal(0)) + Decimal(str(round(amount, 4)))
    return {"count": count, "revenue": [{"currency": currency, "value": format(value, "f")} for currency, value in sums.items()]}


def _came(groups: list[dict]) -> dict:
    return {"count": sum(_count(group) for group in groups)}


def _orders(call, domain: list, *by: str) -> list[dict]:
    return list(_groups(call, {"model": ORDERS, "groupby": [*by, "currency_id"], "aggregates": ["__count", AMOUNT], "domain": domain}))


def _leads(call, domain: list, *by: str) -> list[dict]:
    """Odoo archives a lost lead, which was a lead all the same."""
    return list(_groups(call, {"model": LEADS, **({"groupby": list(by)} if by else {}), "aggregates": ["__count"], "domain": domain,
                               "context": {"active_test": False}}))


def sales_total(call, domain: list) -> dict:
    """How many orders the filter finds and what they come to, one amount a currency."""
    return _sold(_orders(call, domain))


def leads_total(call, domain: list) -> dict:
    """How many leads the filter finds."""
    groups = _leads(call, domain)
    if len(groups) != 1:
        raise Unread("groups")
    return _came(groups)


def _by_campaign(groups: list[dict], total) -> dict:
    """`total` of each campaign's rows and of all of them. Two campaigns Odoo shows by one name are one, and what has no
    campaign is the row whose campaign is None."""
    rows: dict[str | None, list[dict]] = {}
    for group in groups:
        found = group.get("campaign_id", 0)
        if found is not False and not (isinstance(found, (list, tuple)) and len(found) == 2 and isinstance(found[1], str)):
            raise Unread("campaign")
        rows.setdefault(found[1] if found else None, []).append(group)
    return {"rows": [{"campaign": name, **total(own)} for name, own in rows.items()], "total": total(groups)}


def sales_campaigns(call, domain: list) -> dict:
    return _by_campaign(_orders(call, domain, "campaign_id"), _sold)


def leads_campaigns(call, domain: list) -> dict:
    return _by_campaign(_leads(call, domain, "campaign_id"), _came)


def campaign_names(call) -> dict:
    """Every campaign Odoo knows, an archived one included, by the name its orders and leads show it by: one that brought
    nothing is told from one Odoo never heard of."""
    names = [group.get("title") for group in _groups(call, {"model": CAMPAIGNS, "groupby": ["title"], "aggregates": ["__count"],
                                                            "domain": [], "context": {"active_test": False}})]
    if not all(isinstance(name, str) for name in names):
        raise Unread("names")
    return {"names": names}


def _name(group: dict, by: str) -> str | None:
    """What a group of `by` is: the start of its day as Odoo writes it, or its record's name, None for no record."""
    said, day = group.get(by), by.endswith(":day")
    if said is False and not day:
        return None
    if day and isinstance(said, str):
        # Before Odoo 19 a day is named in the user's own language, with its start beside it.
        said = [group["__range"][by]["from"], said]
    if not isinstance(said, (list, tuple)) or len(said) != 2 or not isinstance(said[not day], str):
        raise Unread("group")
    return said[not day]


def counts_by(call, model: str, domain: list, by: str, zone: str | None = None) -> list[list]:
    """How many the filter finds in each group of `by`, a related record or a ``field:day`` whose days are cut in `zone`."""
    context = {**({"active_test": False} if model == LEADS else {}), **({"tz": zone} if zone else {})}
    # An Odoo before 19 repeats the whole filter in every group, and the Engine cuts a long answer.
    limit = max(1, min(100, 20000 // (300 + len(json.dumps(domain)))))
    found: dict = {}
    for group in _groups(call, {"model": model, "groupby": [by], "aggregates": ["__count"], "domain": domain, "context": context, "limit": limit}):
        name = _name(group, by)
        found[name] = found.get(name, 0) + _count(group)
    return [[name, count] for name, count in found.items()]


def refusal(unread: Unread) -> str | None:
    """Odoo's own reason when it was reached and would not count by the filter; None when it was not reached."""
    if not unread.said or not TOOL_SAID.match(unread.said):
        return None
    said = TOOL_SAID.sub("", unread.said).strip()
    if said.lower().startswith(NOT_REACHED):
        return None
    return ERROR_NAME.sub("", said)[:300] or None


def _db():
    db = app_read.plugin_data()
    db.execute("CREATE TABLE IF NOT EXISTS app_rules (app TEXT PRIMARY KEY, profile TEXT NOT NULL, rule TEXT NOT NULL)")
    return db


FIRST_RULE = {"profile": None, "sales": None, "leads": None}


def kept_rule() -> dict:
    """The rule of the Company whose main profile's scope is entered: ``{profile, sales, leads}``, null for the first ones."""
    with contextlib.closing(_db()) as db:
        row = db.execute("SELECT profile, rule FROM app_rules WHERE app = ?", (APP,)).fetchone()
    return {"profile": row[0], **json.loads(row[1])} if row else FIRST_RULE


def _keep_rule(before: dict, profile: str, sales, leads) -> bool:
    """The rule kept over `before`, the one it was made on; False when another was kept meanwhile."""
    with contextlib.closing(_db()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT profile, rule FROM app_rules WHERE app = ?", (APP,)).fetchone()
        if ({"profile": row[0], **json.loads(row[1])} if row else FIRST_RULE) != before:
            return False
        db.execute("INSERT OR REPLACE INTO app_rules VALUES (?, ?, ?)", (APP, profile, json.dumps({"sales": sales, "leads": leads})))
    return True


def shown(rule: dict) -> dict:
    """The rule as a person wrote it."""
    sales, leads = rule["sales"], rule["leads"]
    return {"sales": sales and {"filter": sales["text"], "date": ".".join(name for name, _ in sales["path"])},
            "leads": leads and {"filter": leads["text"]}}


def orders_of(rule: dict | None, span: dict, zone) -> list:
    """The filter of the orders a rule counts in these days."""
    rule = rule or FIRST_SALES
    return counted(rule, edge(span["since"], rule["type"], zone), edge(span["until"], rule["type"], zone, 1))


def leads_of(rule: dict | None, span: dict, zone) -> list:
    return [*(rule["filter"] if rule else []), ["create_date", ">=", edge(span["since"], "datetime", zone)],
            ["create_date", "<", edge(span["until"], "datetime", zone, 1)]]


def _key(profile: str, read, domain: list, zone=None) -> str:
    """What a reading is kept by. `zone` is the one its days were cut in: two may start and end a period at one moment and
    cut the days between them apart."""
    return hashlib.sha256(json.dumps([profile, read.__name__, domain, zone and str(zone)]).encode()).hexdigest()


class Company(app_read.Company):
    """One Company's sales and leads."""

    APP = APP

    def _reader(self, rule: dict) -> str:
        return rule["profile"] if rule["profile"] in self.holders else self.holders[0]

    def _read(self, asked_of, what: str = "") -> dict:
        """`asked_of(rule, here, part)`, with the state of an answer about the rule's figures. `part(read, *more)` is one of
        them, `read(profile, *more)`, which may be unread and leave the others. `what` is whose turn it waits for."""
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            rule, here = kept_rule(), self.now()
        profile = self._reader(rule)

        def part(read, *more) -> dict:
            try:
                return {"state": "read", **read(profile, *more)}
            except Unread as unread:
                logger.info("gtmworks: Odoo's totals could not be read through %s: %s %s", profile, unread, refusal(unread) or "")
                return {"state": "unread"}
        try:
            with self._alone(what):
                return {"state": "read", "app": APP, **asked_of(rule, here, part)}
        except Unread:
            return {"state": "unread"}

    def sales(self, days: int, fresh: bool) -> dict:
        return self._counted(lambda today: periods(today, days), fresh)

    def over(self, span: dict) -> dict:
        """The sales and the leads of any days, as ``sales`` gives a period's: a figure's window (#5940)."""
        said = self._counted(lambda _today: {"span": span}, False)
        return {**said["span"], "state": "read", "rule": said["rule"]} if said["state"] == "read" else said

    def _counted(self, spans, fresh: bool) -> dict:
        """The sales and the leads of each of ``spans(today)``, by its name, with the rule they were counted by."""
        asked = self.clock()
        return self._read(lambda rule, here, part: {"rule": shown(rule), **{
            name: {**span, "sales": part(self._sales, rule["sales"], span, here.tzinfo, asked, fresh),
                   "leads": part(self._leads, rule["leads"], span, here.tzinfo, asked, fresh)}
            for name, span in spans(here.date()).items()}})

    def charts(self, days: int) -> dict:
        """The sales and the leads of the last `days` whole days by day and by channel, each the whole of the figure `sales`
        gives, counted by the same rule through the same sign-in."""
        def read(rule, here, part) -> dict:
            span, order = periods(here.date(), days)["current"], rule["sales"] or FIRST_SALES
            # Odoo groups by a date of the order's own. A date on another record may be several, and the order counts on the first.
            own = order["path"][0][0] if len(order["path"]) == 1 else None
            return {**span, "sales": part(self._chart, ORDERS, self._sales, rule["sales"], orders_of, own, order["type"], span, here.tzinfo),
                    "leads": part(self._chart, LEADS, self._leads, rule["leads"], leads_of, "create_date", "datetime", span, here.tzinfo)}
        return self._read(read, " charts")

    def _chart(self, profile: str, model: str, count, rule: dict | None, filter_of_days, field: str | None, kind: str, span: dict, zone) -> dict:
        """What `count` finds by `rule` in `span`, by day and by channel."""
        domain = filter_of_days(rule, span, zone)

        def daily(_said: dict, asked: float, fresh: bool) -> list:
            starts = {edge(day, kind, zone): day for day in days_in(span)}
            if field:
                said = self._through(profile, lambda call: counts_by(call, model, domain, f"{field}:day", getattr(zone, "key", None)))
                # An Odoo that does not know this time zone cuts its days elsewhere, without a word.
                if all(start in starts for start, _ in said):
                    return [[starts[start], found] for start, found in said]
            return [[day, one_day(day, asked, fresh)] for day in starts.values()]

        def one_day(day: str, asked: float, fresh: bool) -> int | None:
            try:
                return count(profile, rule, {"since": day, "until": day}, zone, asked, fresh)["count"]
            except Unread:
                return None
        total, parts = self._parts(
            _key(profile, counts_by, [model, *domain], zone), "count", lambda asked, fresh: count(profile, rule, span, zone, asked, fresh),
            {"days": daily, "channels": lambda *_: self._through(profile, lambda call: counts_by(call, model, domain, CHANNEL))})
        return {"at": total["at"], "series": [{"unit": None, "total": total["count"], "days": by_day(*parts["days"], span), "channels": by_channel(*parts["channels"])}]}

    def campaigns(self, days: int) -> dict:
        """The sales and the leads of the last `days` for each campaign, and the campaigns Odoo knows."""
        asked = self.clock()

        def read(rule, here, part) -> dict:
            span = periods(here.date(), days)["current"]
            return {**span, "sales": part(self._grouped, sales_campaigns, sales_total, orders_of(rule["sales"], span, here.tzinfo), here.tzinfo, asked),
                    "leads": part(self._grouped, leads_campaigns, leads_total, leads_of(rule["leads"], span, here.tzinfo), here.tzinfo, asked),
                    "known": part(self._names, asked)}
        return self._read(read, " campaigns")

    def _sales(self, profile: str, rule: dict | None, span: dict, zone, asked: float, fresh: bool) -> dict:
        return self._total(profile, sales_total, orders_of(rule, span, zone), zone, asked, fresh)

    def _leads(self, profile: str, rule: dict | None, span: dict, zone, asked: float, fresh: bool) -> dict:
        return self._total(profile, leads_total, leads_of(rule, span, zone), zone, asked, fresh)

    def _total(self, profile: str, read, domain: list, zone, asked: float, fresh: bool) -> dict:
        key = _key(profile, read, domain, zone)
        return self._kept(key, asked, fresh) or self._keep(key, self._through(profile, lambda call: read(call, domain)))

    def _grouped(self, profile: str, read, total, domain: list, zone, asked: float) -> dict:
        """The rows of `read`, given again only while no newer `total` of the same filter is kept, and kept as that total."""
        key, whole_key = _key(profile, read, domain, zone), _key(profile, total, domain, zone)
        whole, kept = self._kept(whole_key, asked, False), self._kept(key, asked, False)
        if kept and not (whole and whole["at"] > kept["at"]):
            return kept
        said = self._through(profile, lambda call: read(call, domain))
        self._keep(whole_key, said["total"])
        return self._keep(key, {"rows": said["rows"]})

    def _names(self, profile: str, asked: float) -> dict:
        key = _key(profile, campaign_names, [])
        return self._kept(key, asked, False) or self._keep(key, self._through(profile, campaign_names))

    def save(self, sales: dict | None, leads: dict | None, was: dict | None = None) -> dict:
        """The rule replaced once Odoo has counted by it, with what it counts in the last 30 days; what Odoo refuses is
        said and nothing is kept. A part left as a Company starts with holds nothing back: an Odoo with no CRM has no leads.
        A part its writer left as they were shown it (`was`) is the one kept now, and one changed since by another is theirs."""
        if not self.holders:
            return {"state": "no_app"}
        with self.scope(self.main):
            before, here = kept_rule(), self.now()
        span, asked = periods(here.date(), TRIED_DAYS)["current"], self.clock()
        there, mine = shown(before), {"sales": sales, "leads": leads}
        left = {name for name in mine if was is not None and mine[name] == was[name]}
        if was is not None and any(name not in left and there[name] not in (was[name], mine[name]) for name in mine):
            return {"state": "changed", "rule": there}
        part = "sales"
        try:
            new_sales = None if "sales" in left else sales and {"text": sales["filter"], "filter": filter_of(sales["filter"])}
            part = "leads"
            new_leads = before["leads"] if "leads" in left else leads and {"text": leads["filter"], "filter": filter_of(leads["filter"])}
            for profile in sorted(self.holders, key=lambda name: name != self._reader(before)):
                found = {}
                try:
                    part = "sales"
                    tried = before["sales"] if "sales" in left else new_sales and {
                        **new_sales, **self._through(profile, lambda call: date_field(call, sales["date"]))}
                    for part, own, read in (("sales", tried, self._sales), ("leads", new_leads, self._leads)):
                        try:
                            found[part] = read(profile, own, span, here.tzinfo, asked, True)["count"]
                        except Unread:
                            if own:
                                raise
                            found[part] = None
                    self._left()
                except Unread as unread:
                    said = refusal(unread)
                    if said:
                        raise Wrong("odoo", said=said) from unread
                    continue
                if found == {"sales": None, "leads": None}:
                    continue
                with self.scope(self.main):
                    kept = _keep_rule(before, profile, tried, new_leads)
                if not kept:
                    # Another's rule was kept while Odoo counted by this one: it is asked again over theirs.
                    return self.save(sales, leads, was if was is not None else there)
                return {"state": "saved", "days": TRIED_DAYS, **found}
        except Wrong as wrong:
            return {"state": "refused", "part": part, **wrong.answer}
        return {"state": "unread"}


def _part(body: dict, name: str, keys: tuple[str, ...]) -> dict | None:
    part = body.get(name)
    if part is None and name in body:
        return None
    if not isinstance(part, dict) or not all(isinstance(part.get(key), str) and len(part[key]) <= MOST_TEXT for key in keys):
        raise ValueError(name)
    return {key: part[key].strip() for key in keys}


def answer(body, act: str, company_of) -> dict:
    """One route's answer; ValueError when the request is not one it answers. `company_of(main, profiles)` is a Company."""
    main, profiles = named(body)
    if act == "rule":
        def rule(asked: dict) -> dict:
            return {"sales": _part(asked, "sales", ("filter", "date")), "leads": _part(asked, "leads", ("filter",))}
        was = body.get("was")
        if was is not None and not isinstance(was, dict):
            raise ValueError("was")
        asked, shown_as = rule(body), None if was is None else rule(was)
        return company_of(main, profiles).save(**asked, was=shown_as)
    days = days_of(body)
    if act == "charts":
        return company_of(main, profiles).charts(days)
    if act == "campaigns":
        return company_of(main, profiles).campaigns(days)
    return company_of(main, profiles).sales(days, body.get("fresh") is True)


ROUTES = {"/gtmworks/sales": "sales", "/gtmworks/sales/charts": "charts", "/gtmworks/sales/campaigns": "campaigns",
          "/gtmworks/sales/rule": "rule"}


def register(ctx) -> None:
    app_read.serve(ctx, Company, ROUTES, answer)
