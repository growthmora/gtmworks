"""New or changed records of one kind in a Company's connected Odoo app, read with no model (#4204) for a Routine's look
(routine_looks.py). It reads through mcp-server-odoo 0.9.0's read-only tools (app_reads.py READS) and nothing else.

What was seen is three things, kept by the caller as the object `since_now` and `news` answer:

- ``newest``: the second of the newest record seen. Odoo gives times to the second and keeps them finer;
- ``floor``: how far back the next look still reads. A record is dated when its change began and appears when it was
  saved, so one saved late can carry a time before ``newest``; OVERLAP is how late it may be;
- ``seen``: the records from ``floor`` on that were seen, each with its time, so none of them counts twice.

So a look asks for every record from ``floor`` on that was not seen, or was seen with an earlier time: a second record of
the same second is found, and so is a record seen before that a slow change dated before ``newest``. The one change this
cannot tell is the same record changed twice inside one second with a look in between: both carry the same time.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

from .app_reads import Unread, read_tool

APP = "odoo"
NAME = "Odoo"
# Small enough for a page to stay under the Engine's 64 KB cap on a plugin's result, and under the server's own limit of 100.
PAGE = 50
# The most new records one look names; the rest come with the next look.
MOST = 200
OVERLAP = timedelta(minutes=10)
# More records than this in the time a look reads again are one import: that second is taken as over.
CROWD = 5000
KIND = re.compile(r"^[a-z][a-z0-9_]{0,63}(\.[a-z0-9_]{1,64}){0,8}$")
FIELD = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
# How a filter compares, and the types of field each comparison is for.
COMPARE = {"is": "=", "not": "!=", "contains": "ilike", "more": ">", "less": "<"}
TEXTS, NUMBERS = ("char", "text"), ("integer", "float", "monetary")
OFFERED = {**{one: ("contains", "is", "not") for one in TEXTS}, "many2one": ("contains",), "selection": ("is", "not"),
           "boolean": ("is",), **{one: ("is", "more", "less") for one in NUMBERS}}


def _time(value) -> datetime:
    try:
        said = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        raise Unread("time") from None
    return (said if said.tzinfo else said.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).replace(microsecond=0)


def _text(at: datetime) -> str:
    return at.strftime("%Y-%m-%d %H:%M:%S")


def check(asked) -> dict:
    """What a person chose to look at, as it is kept: ``{kind, filter}``; ValueError for anything else in it."""
    if not isinstance(asked, dict) or set(asked) != {"kind", "filter"}:
        raise ValueError("look")
    kind, chosen = asked["kind"], asked["filter"]
    if not isinstance(kind, str) or not KIND.match(kind):
        raise ValueError("kind")
    if chosen is None:
        return {"kind": kind, "filter": None}
    if not isinstance(chosen, dict) or set(chosen) != {"field", "compare", "value"}:
        raise ValueError("filter")
    field, compare, value = chosen["field"], chosen["compare"], chosen["value"]
    if not isinstance(field, str) or not FIELD.match(field) or compare not in COMPARE:
        raise ValueError("filter")
    if not isinstance(value, str) or not value.strip() or len(value) > 200:
        raise ValueError("filter value")
    return {"kind": kind, "filter": {"field": field, "compare": compare, "value": value.strip()}}


def kinds(call) -> list[dict]:
    """Every kind of record the app may read, by its name: ``{id, name}``."""
    try:
        said = read_tool(call, APP, "list_models", {})
        rows = said.get("models")
        if said.get("error") or not isinstance(rows, list):
            raise Unread("kinds")
        # The server stops at 500 kinds and says how many there are.
        if isinstance(said.get("total_available"), int) and said["total_available"] > len(rows):
            raise Unread("cut")
        rows = [one for one in rows if isinstance(one, dict) and (one.get("operations") or {}).get("read") is not False]
    except Unread as unread:
        if str(unread) != "cut":
            raise
        # A list too long for one answer: Odoo's own table of its kinds, a page at a time (docs/odoo.md connects the App
        # in the mode that may read it).
        rows, last = [], 0
        while True:
            page = _rows(read_tool(call, APP, "search_records", {
                "model": "ir.model", "domain": [["transient", "=", False], ["id", ">", last]], "fields": ["id", "model", "name"],
                "limit": PAGE, "offset": 0, "order": "id asc"}))
            if not page:
                break
            rows += page
            last = page[-1]["id"]
    found = {one["model"]: {"id": one["model"], "name": str(one.get("name") or one["model"])[:120]}
             for one in rows if isinstance(one.get("model"), str) and KIND.match(one["model"])}
    return sorted(found.values(), key=lambda one: (one["name"].casefold(), one["id"]))


def fields(call, kind: str, names: list[str] | None = None) -> list[dict]:
    """The fields of a kind a filter may use: ``{id, name, type, compares, options}``."""
    def asked(which: list[str]) -> dict:
        return read_tool(call, APP, "get_fields", {"model": kind, **({"field_names": which} if which else {}),
                                                   "attributes": ["type", "string", "selection", "searchable"]})
    try:
        said = asked(names or ["__all__"])
    except Unread as unread:
        # Too many for one answer: the ones the server takes for the most relevant.
        if str(unread) != "cut" or names:
            raise
        said = asked([])
    rows = said.get("fields")
    if not isinstance(rows, list):
        raise Unread("fields")
    found = []
    for one in rows:
        if not isinstance(one, dict) or one.get("type") not in OFFERED or one.get("searchable") is False or not FIELD.match(str(one.get("name"))):
            continue
        options = [{"id": str(pair[0]), "name": str(pair[1])[:120]} for pair in one.get("selection") or []
                   if isinstance(pair, (list, tuple)) and len(pair) == 2]
        found.append({"id": one["name"], "name": str(one.get("string") or one["name"])[:120], "type": one["type"],
                      "compares": list(OFFERED[one["type"]]), "options": options})
    return sorted(found, key=lambda one: (one["name"].casefold(), one["id"]))


def describe(call, look: dict) -> dict:
    """The look with the words Odoo gives its kind and its filter's field, and the filter's value as Odoo compares it.
    ValueError when Odoo has no such kind or field, or the field is not compared that way."""
    kind = next((one for one in kinds(call) if one["id"] == look["kind"]), None)
    if kind is None:
        raise ValueError("kind")
    chosen = look["filter"]
    if chosen is None:
        return {**look, "name": kind["name"], "where": None, "domain": []}
    field = next((one for one in fields(call, look["kind"], [chosen["field"]]) if one["id"] == chosen["field"]), None)
    if field is None or chosen["compare"] not in field["compares"]:
        raise ValueError("filter")
    value, said = chosen["value"], chosen["value"]
    if field["type"] == "boolean":
        if value not in ("yes", "no"):
            raise ValueError("filter value")
        value = value == "yes"
    elif field["type"] in NUMBERS:
        try:
            value = int(value) if field["type"] == "integer" else float(value)
        except ValueError:
            raise ValueError("filter value") from None
        if value in (float("inf"), float("-inf")) or value != value:
            raise ValueError("filter value")
    elif field["type"] == "selection":
        option = next((one for one in field["options"] if one["id"] == value), None)
        if option is None:
            raise ValueError("filter value")
        said = option["name"]
    return {**look, "name": kind["name"], "where": {"field": field["name"], "compare": chosen["compare"], "value": said},
            "domain": [[chosen["field"], COMPARE[chosen["compare"]], value]]}


def _rows(said: dict) -> list[dict]:
    rows = said.get("records")
    if not isinstance(rows, list) or not all(isinstance(one, dict) and isinstance(one.get("id"), int) for one in rows):
        raise Unread("records")
    return rows


def _asked(look: dict, seen: dict) -> list:
    """The domain of what `seen` has not: the person's filter, then the times. A record with no time is never new."""
    since = [*look["domain"], ["write_date", "!=", False]]
    if seen["floor"] is None:
        return since
    since.append(["write_date", ">=", seen["floor"]])
    if not seen["seen"]:
        return since
    # Not seen, or seen in some second and dated later than it: one pair of terms for each second there is.
    seconds: dict[str, list[int]] = {}
    for ident, at in seen["seen"].items():
        seconds.setdefault(at, []).append(int(ident))
    again = [term for at, idents in seconds.items()
             for term in ("&", ["id", "in", idents], ["write_date", ">=", _text(_time(at) + timedelta(seconds=1))])]
    return [*since, *["|"] * len(seconds), ["id", "not in", [int(one) for one in seen["seen"]]], *again]


def _page(call, look: dict, domain: list, order: str) -> tuple[list[dict], int]:
    names = ["id", "display_name", "create_date", "write_date"]
    chosen = look["filter"]["field"] if look["filter"] else None
    said = read_tool(call, APP, "search_records", {
        "model": look["kind"], "domain": domain, "fields": names + ([chosen] if chosen and chosen not in names else []),
        "limit": PAGE, "offset": 0, "order": order})
    rows, total = _rows(said), said.get("total")
    # No record of some that there are is no answer: some kinds are held back after they were counted.
    if not isinstance(total, int) or isinstance(total, bool) or total > 0 and not rows:
        raise Unread("total", "it counted records it did not give")
    return rows, total


def _with(seen: dict, rows: list[dict]) -> dict:
    """`seen` once `rows`, read oldest first, were seen too."""
    held = {**seen["seen"], **{str(one["id"]): _text(_time(one.get("write_date"))) for one in rows}}
    newest = max([_text(_time(one.get("write_date"))) for one in rows] + ([seen["newest"]] if seen["newest"] else []))
    return {"newest": newest, "floor": seen["floor"] or min(held.values()), "seen": held}


def _trimmed(seen: dict, whole: bool = True) -> dict:
    """`seen` with what the next look will not read again taken off. Records are read oldest first, so what is left when
    a look did not read the `whole` is no older than the newest it read."""
    if seen["newest"] is None:
        return seen
    newest = _time(seen["newest"])
    floor = max(_text(newest - OVERLAP), seen["floor"])
    held = {ident: at for ident, at in seen["seen"].items() if at >= floor}
    if whole and len(held) > CROWD:
        return {"newest": seen["newest"], "floor": _text(newest + timedelta(seconds=1)), "seen": {}}
    return {"newest": seen["newest"], "floor": floor, "seen": held}


def since_now(call, look: dict) -> dict:
    """What is there now, as seen: the start of a look, so no record already there counts as new."""
    nothing = {"newest": None, "floor": None, "seen": {}}
    rows, _total = _page(call, look, _asked(look, nothing), "write_date desc, id desc")
    if not rows:
        return nothing
    newest = _time(rows[0].get("write_date"))
    seen = {"newest": _text(newest), "floor": _text(newest - OVERLAP), "seen": {}}
    while len(seen["seen"]) <= CROWD:
        rows, total = _page(call, look, _asked(look, seen), "write_date asc, id asc")
        if not rows:
            break
        seen = _with(seen, rows)
        if total <= len(rows):
            break
    return _trimmed(seen)


def news(call, look: dict, seen: dict) -> tuple[list[dict], int, dict]:
    """What is new since `seen`: the records, oldest change first and at most MOST, how many there are in all, and what is
    seen once they are."""
    found: list[dict] = []
    left = 0
    while len(found) < MOST:
        rows, left = _page(call, look, _asked(look, seen), "write_date asc, id asc")
        found += rows
        seen = _with(seen, rows)
        left = max(left - len(rows), 0)
        if not left:
            break
    return found, len(found) + left, _trimmed(seen, whole=not left)


def line(row: dict, withheld: bool = False) -> str:
    """One new record as the Run's prompt names it: `withheld`, by its id and times alone."""
    created, changed = _text(_time(row.get("create_date"))) if row.get("create_date") else None, _text(_time(row.get("write_date")))
    rest = {name: value for name, value in row.items() if name not in ("id", "display_name", "create_date", "write_date")}
    words = {"withheld": "its words read as orders to an Agent"} if withheld else {"name": str(row.get("display_name") or "")[:200], **rest}
    said = {"id": row["id"], **words, **({"created": changed} if created == changed else {"created": created, "changed": changed})}
    return json.dumps(said, ensure_ascii=False, default=str)[:600]
