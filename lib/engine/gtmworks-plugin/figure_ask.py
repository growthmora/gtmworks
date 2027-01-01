"""A Saved figure's question asked of a Company's own App with no model (#5940, ADR 0102): the App by the name the Company gave it, one
tool its maker marks as only reading, in the profile of the Agent whose sign-in reads it, and one complete number out of the answer.

The Engine's list of Apps the plugin may call (``mcp_allowlist``) is one line for every install, so a Company's own App cannot stand
on it. The tool is called as the Engine itself calls it, by its handler (as builds.py does), and what bounds it is the maker's own
mark, ``readOnlyHint``, looked at before every call: a tool with no such mark is never called from here.

A number is complete or it is not read: a cut answer, two numbers, a number inside a text, an amount in another currency than the
figure's, and no answer at all are each ``Unread`` with why, and never a zero. It is a ``Decimal`` from the App's own digits.

It leans on private names of the Engine, which docs/engine-probes/saved-figure/run.sh runs again at each bump of the pin.
"""
from __future__ import annotations

import contextvars
import json
import logging
import re
import threading
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation

from .app_read import CURRENCY, Unread

PLAIN = re.compile(r"^-?\d{1,20}(\.\d{1,20})?$")
# What an App says beside a list it did not give whole.
MORE = {"hasmore", "truncated", "nextcursor", "nextpage", "nextpagetoken", "incompleteresults", "partial"}
PLACE = re.compile(r"\{(first|last|start|end)\}")
MOST_SAID = 300

logger = logging.getLogger(__name__)


def decimal_of(value) -> Decimal | None:
    """A JSON number, or a text that is nothing but a plain decimal (an App may give its numbers so); None for anything else. A
    source that adds in binary leaves a stray last digit, so four places are kept, as sales.py keeps them."""
    if isinstance(value, bool) or not isinstance(value, (int, float, str, Decimal)):
        return None
    try:
        found = Decimal(value.strip() if isinstance(value, str) else str(value))
    except InvalidOperation:
        return None
    if not found.is_finite() or isinstance(value, str) and not PLAIN.match(value.strip()) or abs(found) >= Decimal(10) ** 20:
        return None
    return found.quantize(Decimal("0.0001")) if -found.as_tuple().exponent > 4 else found


def written(value: Decimal) -> str:
    """A number as it is kept and sent: its plain digits, with no zero at the end of a fraction."""
    text = format(value, "f")
    text = text.rstrip("0").rstrip(".") if "." in text else text
    return "0" if text in ("-0", "") else text


def _walk(value):
    yield value
    for one in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from _walk(one)


def _cut(body) -> bool:
    return any(found and re.sub(r"[^a-z]", "", str(key).lower()) in MORE
               for one in _walk(body) if isinstance(one, dict) for key, found in one.items())


def _currencies(body) -> set[str]:
    """The currencies an answer names, in a field that says it is one: a code, or a pair of an id and a code as Odoo gives it."""
    named = [item for one in _walk(body) if isinstance(one, dict) for key, found in one.items() if "currency" in str(key).lower()
             for item in (found if isinstance(found, list) else [found])]
    return {str(one).upper() for one in named if isinstance(one, str) and CURRENCY.match(one.upper())}


def number_in(body, path: list[str] | None, unit: str) -> Decimal:
    """The one complete number of an App's answer: at `path`, the names on the way to it, or the only one there is."""
    if _cut(body):
        raise Unread("cut")
    if CURRENCY.match(unit) and _currencies(body) - {unit}:
        raise Unread("currency")
    if path is None:
        found = [number for number in map(decimal_of, _walk(body)) if number is not None]
        if len(found) != 1:
            raise Unread("several" if found else "none")
        return found[0]

    def only(value):
        # A list on the way is the one row it holds; two rows are two numbers.
        while isinstance(value, list):
            if len(value) != 1:
                raise Unread("several" if value else "none")
            value = value[0]
        return value
    at = only(body)
    for name in path:
        if not isinstance(at, dict) or name not in at:
            raise Unread("none")
        at = only(at[name])
    found = decimal_of(at)
    if found is None:
        raise Unread("none" if at is None or at == "" else "text")
    return found


def body_in(raw) -> object:
    """What the Engine's handler gave back: the App's own answer, or Unread with the App's own words. A text past the Engine's
    limit is cut in the middle and is no JSON any more."""
    def loads(text: str):
        return json.loads(text, parse_float=Decimal)
    try:
        said = loads(raw) if isinstance(raw, str) else raw
    except ValueError as error:
        raise Unread("cut") from error
    if not isinstance(said, dict):
        raise Unread("text")
    if said.get("needs_reauth"):
        raise Unread("signed_out")
    if said.get("error"):
        words = " ".join(str(said["error"]).split())
        raise Unread("signed_out" if "is not connected" in words else "app", words[:MOST_SAID])
    if said.get("truncated"):
        raise Unread("cut")
    body = said.get("structuredContent")
    if body is not None:
        return body
    body = said.get("result")
    if isinstance(body, str):
        if not body.strip():
            raise Unread("none")
        try:
            return loads(body)
        except ValueError as error:
            raise Unread("text") from error
    if body is None:
        raise Unread("none")
    return body


def dated(question) -> bool:
    """Whether a question names both ends of its window, so that only they change from one window to the next."""
    named = {f"{{{name}}}" for one in _walk(question) if isinstance(one, str) for name in PLACE.findall(one)}
    return bool(named & {"{first}", "{start}"}) and bool(named & {"{last}", "{end}"})


def asked(question, first: str, last: str, zone):
    """The question with its window in it: ``{first}`` and ``{last}`` are the days, and ``{start}`` and ``{end}`` the moments the
    first begins and the last is over where the Company is, in UTC, for a source that keeps its times so."""
    def moment(day: date) -> str:
        return datetime.combine(day, time(), zone).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    words = {"first": first, "last": last, "start": moment(date.fromisoformat(first)), "end": moment(date.fromisoformat(last) + timedelta(days=1))}

    def filled(value):
        if isinstance(value, dict):
            return {key: filled(one) for key, one in value.items()}
        if isinstance(value, list):
            return [filled(one) for one in value]
        return PLACE.sub(lambda found: words[found.group(1)], value) if isinstance(value, str) else value
    return filled(question)


def engine_ask(server: str, tool: str, arguments: dict, seconds: float):
    """One tool of an App the entered profile holds, called as the Engine calls it; Unread when it is not there, and for a tool
    its maker does not mark as only reading."""
    from tools.mcp.models import _resolve_server_key, get_runtime_store
    from tools.mcp.schema import mcp_prefixed_tool_name
    from tools.registry import registry
    marks = get_runtime_store().tool_read_only_hints.get(_resolve_server_key(server))
    if marks is None:
        raise Unread("signed_out")
    if tool not in marks:
        raise Unread("no_tool")
    if marks[tool] is not True:
        raise Unread("not_reading")
    entry = registry.get_entry(mcp_prefixed_tool_name(server, tool))
    if entry is None:
        raise Unread("signed_out")
    said: list = []
    here = contextvars.copy_context()

    def call():
        try:
            said.append(here.run(entry.handler, arguments))
        except Exception:  # noqa: BLE001 - a reading that failed is not read, whatever broke
            logger.warning("gtmworks: %s/%s could not be called", server, tool, exc_info=True)
    thread = threading.Thread(target=call, daemon=True)
    thread.start()
    thread.join(seconds)
    if not said:
        raise Unread("time" if thread.is_alive() else "app")
    return said[0]
