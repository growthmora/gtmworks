"""What Agents changed outside, and what was refused (#5939, ADR 0113 item 10): one row around every call of an App's tool that
may have changed something, kept in the plugin's own data of the Company's main profile, so that the Activity log reads the
whole team's in one place (dashboard/plugin_api.py, GET /outward-acts) and the main Agent does too (TOOL).

A row is written as the call starts (``started``) and settled as it ends (``done``, ``failed``, ``refused`` or ``unknown``, when no
answer says what came of it). A tool its maker marks read-only leaves none; one with no mark at all is kept, and says that it
*may* have changed something. Hermes runs the same two hooks for a call made through its tool search, by the tool's own name.

What the row holds: when, which Agent, where (a chat, a Task or a Routine), the App, the tool, what it was done to, the fields
with the value before where the call or the answer says it, the amount, the state with its reason, and whose yes it was:
a person's message, a Permission request a person allowed, a Standing permission, or nobody's, which a call the Engine refused always is.

What it never holds: a secret, taken out by the code that takes it out of a Permission request (asked_calls.py), and the words of a
message to a person, of which it keeps the length and the link. What an App answers is read for its link, its values before and its refusal alone.

Nothing here stops or changes a call: a row that cannot be written is said in the Engine's log and, once the store answers
again, by a row of its own (``missing``). Rows are kept 13 months and never trimmed by their number.

It leans on private names of the Engine (``tools.mcp.models._store``, ``approval.gate._approval_scope``): without them a tool counts as
one with no mark, and a Standing permission as the yes the Turn has.
"""
from __future__ import annotations

import contextlib
import json
import logging
import os
import re
import sys
import threading
import time
import types
import uuid
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from . import asked_calls, askers, handed, recall, results

logger = logging.getLogger(__name__)

TOOL = "gtmworks_outward_acts"
STARTED, DONE, FAILED, REFUSED, UNKNOWN, MISSING = "started", "done", "failed", "refused", "unknown", "missing"
MESSAGE, REQUEST, STANDING, NOBODY = "message", "request", "standing", "nobody"
MAIN = re.compile(r"^co-[0-9a-f]{32}$")
# Thirteen months, by the longest they can be.
KEPT_SECONDS = 397 * 86400
# A call with no end after this long has none to come: its process is gone.
LOST_SECONDS = 3600
NEWEST, MOST = 50, 200
# Calls between their two hooks, and the most of a call that is written down.
RUNNING = 500
VALUE, FIELDS, WHY, LINK = 300, 40, 300, 600
LONGEST_ANSWER = 200_000
SESSIONS = 50

# Hermes's own tools of an App's resources and prompts, which the App's maker marks in no way (tools/mcp/schema.py).
READING = ("list_resources", "read_resource", "list_prompts", "get_prompt", "list_event_types")
# A call that sends words to a person, by its tool's name, and the arguments that hold a person's words whatever the tool.
SENDS = re.compile(r"(?:^|_)(?:send|sent|message|messages|email|emails|mail|gmail|reply|replies|respond|sms|whatsapp|dm|chat|"
                   r"comment|comments|draft|drafts|forward|notify|notification|invite|invites|invitation|invitations|broadcast)(?:_|$)")
WORDS = re.compile(r"(?:^|_)(?:body|message|messages|text|html|reply|comment|caption|greeting|snippet)(?:_|$)")
# A call that names a person beside words sends them those words, whatever its tool is called.
PERSON = re.compile(r"(?:^|_)(?:to|cc|bcc|recipient|recipients|phone|jid|chat|chat_id|conversation_id|user_id|email|emails|invitee|invitees|attendees)$")
THEIRS = re.compile(r"(?:^|_)(?:content|contents|note|notes|subject|title|memo|words|description|question)$")
# In a message, what may be kept as it is: whom it is to, what it belongs to, and how it was sent.
KEPT_IN_MESSAGE = re.compile(r"(?:^|_)(?:to|cc|bcc|from|recipient|recipients|email|phone|jid|contact|number|channel|user|username|account|id|ids|owner|repo|"
                             r"status|state|type|format|priority|url|link|date|time|at|language)$")
TARGET = re.compile(r"(?:^|_)(?:id|ids|key|number|to|recipient|recipients|channel|email|phone|jid|contact|url|uri|path|file|owner|repo|repository|"
                    r"model|table|database|account|slug|handle|object|resource)$")
AMOUNT = re.compile(r"(?:^|_)(?:budget|amount|price|bid|spend|spending|cost|total|refund|charge|payment|fee|salary|cap)(?:_|$)")
CURRENCY = ("currency", "currency_code")
OLD = re.compile(r"^(?:old|previous|prev|before|current|original)_(.+)$|^(.+)_(?:before|was|old|previous)$")
OLD_SIDE = ("before", "previous", "old", "from", "old_value", "previous_value", "old_values")
# An id of whose a thing is, or of where it stands: not of the thing.
HOLDER = re.compile(r"(?:^|_)(?:owner|user|person|member|author|creator|assignee|parent|account|customer|client|company|business|org|organi[sz]ation|team|workspace|tenant|project|folder|page|request|session)_ids?$")
# The names an answer puts around what it says of the call, which name no thing of their own.
WRAPS = {"", "result", "results", "data", "response", "structured_content", "change", "changes", "changed", "updated", "updates", "diff"}
LINKS = ("permalink", "permalink_url", "html_url", "web_url", "webViewLink", "webLink", "htmlLink", "share_url", "url", "link", "href")

# The Engine's words of a refusal, before a tool runs and inside its answer; then an App's own.
GATE = re.compile(r"^BLOCKED|did not approve|was blocked:|was NOT run: this chat has used|spend limit was reached", re.I)
ENGINE = re.compile(r"BLOCKED|The user did not approve|MCP ", re.I)
APP_NO = re.compile(r"permission denied|access denied|not authori[sz]ed|unauthori[sz]ed|forbidden|insufficient (?:permission|scope|privilege)|"
                    r"(?:do(?:es)? not|don't|doesn't) have (?:the )?(?:\w+ )?(?:permission|access|rights)|not permitted|not allowed", re.I)
RULE = re.compile(r"approvals\.tools (?:(?:deny|ask) )?rules? (\"[^\n]{1,300}?\")(?=[\s).,;:]|$)")
# Words that say nobody knows what came of the call: it was sent, and its answer did not come.
LOST = re.compile(r"timed? ?out|timeout|connection|closed|reset by|disconnect|interrupted|broken pipe|\bEOF\b|cancel", re.I)
NEVER = re.compile(r"is not connected|transport is down|is unreachable after|was NOT run|rejected the last", re.I)

# Of the process: the Engine loads the plugin once for each profile, and tells its approval observers of every one's.
_place = sys.modules.setdefault("gtmworks_outward", types.ModuleType("gtmworks_outward")).__dict__
_lock = _place.setdefault("lock", threading.RLock())
_running: "dict[tuple, dict]" = _place.setdefault("running", {})
_asked: "dict[tuple, str]" = _place.setdefault("asked", {})
_missed: "dict[str, list]" = _place.setdefault("missed", {})


class NoStore(LookupError):
    """This profile's Company, or its main profile, is not found."""


# The store.

def _main(home: str) -> Path:
    """The home of the main profile of this profile's Company."""
    here = Path(home)
    if MAIN.match(here.name):
        return here
    for space in handed._spaces(home):
        main = here.parent / f"co-{space[3:]}"
        if main.is_dir():
            return main
    raise NoStore("the Company's main profile is not found")


@contextlib.contextmanager
def _opened(home: str):
    """The table in the main profile's own data, whichever profile's process this is."""
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override
    from . import store
    main = _main(home)
    token = set_hermes_home_override(str(main))
    try:
        db = store.opened()
    finally:
        reset_hermes_home_override(token)
    try:
        db.execute("CREATE TABLE IF NOT EXISTS outward_acts (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, at REAL NOT NULL, "
                   "ended REAL, agent TEXT NOT NULL, agent_name TEXT NOT NULL, place TEXT NOT NULL, place_id TEXT NOT NULL, board TEXT NOT NULL, sessions TEXT NOT NULL, "
                   "app TEXT NOT NULL, tool TEXT NOT NULL, marked INTEGER NOT NULL, message INTEGER NOT NULL, target TEXT NOT NULL, fields TEXT NOT NULL, "
                   "amount TEXT NOT NULL, link TEXT NOT NULL, state TEXT NOT NULL, why TEXT NOT NULL, yes TEXT NOT NULL, yes_id TEXT NOT NULL)")
        db.execute("CREATE INDEX IF NOT EXISTS outward_acts_at ON outward_acts (at)")
        yield db
    finally:
        with contextlib.suppress(Exception):
            db.close()


COLUMNS = ("id", "at", "ended", "agent", "agent_name", "place", "place_id", "board", "sessions", "app", "tool", "marked", "message", "target", "fields",
           "amount", "link", "state", "why", "yes", "yes_id")
JSONS = ("sessions", "fields", "amount")


def _name(home: str) -> str:
    """The name people call this Agent by now: its rows keep it when the Agent is gone."""
    with contextlib.suppress(Exception):
        from hermes_cli.profiles import read_profile_meta
        return str(read_profile_meta(Path(home)).get("display_name") or "")
    return ""


def _insert(db, row: dict) -> None:
    values = [json.dumps(row[name], ensure_ascii=False) if name in JSONS else row[name] for name in COLUMNS]
    db.execute(f"INSERT INTO outward_acts ({', '.join(COLUMNS)}) VALUES ({', '.join('?' * len(COLUMNS))})", values)


def _blank(home: str, at: float, state: str) -> dict:
    return {"id": uuid.uuid4().hex, "at": at, "ended": None, "agent": Path(home).name, "agent_name": _name(home), "place": "", "place_id": "", "board": "", "sessions": [], "app": "",
            "tool": "", "marked": 0, "message": 0, "target": "", "fields": [], "amount": None, "link": "", "state": state, "why": "",
            "yes": NOBODY, "yes_id": ""}


def _write(home: str, row: dict) -> None:
    """One row in, what is 13 months old out, and a word of each that could not be written before."""
    agent = Path(home).name
    with _lock:
        missed = _missed.pop(agent, [])
    try:
        with _opened(home) as db, db:
            _insert(db, row)
            db.execute("DELETE FROM outward_acts WHERE at < ?", (time.time() - KEPT_SECONDS,))
            for at in missed:
                _insert(db, _blank(home, at, MISSING))
    except Exception:
        with _lock:
            if missed:
                _missed[agent] = [*missed, *_missed.get(agent, ())][-RUNNING:]
        raise


def _lost_line(home: str, at: float, error: Exception) -> None:
    agent = Path(home).name
    with _lock:
        _missed[agent] = [*_missed.get(agent, ()), at][-RUNNING:]
    logger.warning("gtmworks: a line of the Activity log may be missing: what %s did in an App at %s could not be written down (%s)",
                   agent, time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(at)), type(error).__name__)


# The call.

def _marks(tool: str) -> tuple[str, str, bool, bool]:
    """The App and the tool by the names their maker gave them, whether it only reads, and whether its maker marked it at all."""
    app, name = (tool.split("__", 2) + [""])[1:3]
    try:
        from tools.mcp.models import _resolve_server_key, _store
        from tools.mcp.schema import mcp_prefixed_tool_name
        with _store.lock:
            app = _store.tool_server_names.get(tool) or app
            key = _resolve_server_key(app)
            hints = dict(_store.tool_read_only_hints.get(key) or {})
            server = _store.servers.get(key)
        raw = next((one for one in hints if mcp_prefixed_tool_name(app, one) == tool), None)
        if raw is None:
            return app, name, name in READING, False
        return app, raw, hints[raw] is True, hints[raw] is True or _annotated(server, raw)
    except Exception:  # noqa: BLE001 - an Engine that names these otherwise: the tool counts as one with no mark
        return app, name, name in READING, False


def _annotated(server, raw: str) -> bool:
    """Whether the maker said of a tool, in so many words, that it does not only read."""
    for one in getattr(server, "_tools", None) or []:
        if getattr(one, "name", None) == raw:
            said = getattr(one, "annotations", None)
            read = (lambda *names: next((said[n] for n in names if n in said), None)) if isinstance(said, dict) else (
                lambda *names: next((getattr(said, n) for n in names if getattr(said, n, None) is not None), None))
            return read("readOnlyHint", "read_only_hint") is False or read("destructiveHint", "destructive_hint") is not None
    return False


def _leaves(value, path: str = ""):
    """Every value of a call by its name, one inside another by both names."""
    if isinstance(value, dict):
        for key, held in value.items():
            yield from _leaves(held, f"{path}.{key}" if path else str(key))
    elif isinstance(value, list) and any(isinstance(one, (dict, list)) for one in value):
        for index, held in enumerate(value):
            yield from _leaves(held, f"{path}[{index + 1}]" if len(value) > 1 else path)
    else:
        yield path, value


def _leaf(path: str) -> str:
    """The last name of a path, in small letters with its words apart."""
    name = re.sub(r"\[\d+\]$", "", path.rsplit(".", 1)[-1])
    return re.sub(r"[^a-z0-9]+", "_", re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name).lower()).strip("_")


def _in(names, path: str) -> bool:
    """Whether a value, or anything it is inside of, has one of these names."""
    return any(names.search(_leaf(part)) for part in path.split("."))


def _same(one: str, other: str) -> bool:
    """Whether two places of a call are the same thing's: one inside the other, with no list of several things between them."""
    short, long = sorted((one, other), key=len)
    return (not short or long == short or long.startswith(f"{short}.")) and "[" not in long[len(short):]


def _only(found: dict[str, list], name: str):
    """The one value found for a field's name; None when two things of the same call each had another."""
    values = found.get(name) or []
    return values[0] if values and all(one == values[0] for one in values) else None


def _said(value) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)


def _cut(text: str, most: int) -> str:
    return text if len(text) <= most else text[:most - 1] + "…"


def _inner(value):
    """An argument that is itself JSON, as what it holds."""
    if isinstance(value, str) and value[:1] in "{[" and len(value) <= LONGEST_ANSWER:
        with contextlib.suppress(ValueError):
            return _inner(json.loads(value))
    if isinstance(value, dict):
        return {key: _inner(held) for key, held in value.items()}
    return [_inner(one) for one in value] if isinstance(value, list) else value


def _clean(value):
    """A value without its secrets, as a Permission request shows it; None when nothing of it can be shown."""
    return _named("value", value)


def _named(name: str, value):
    """The same of a value its field's name can tell to be a secret."""
    shown = asked_calls._shown("", {name: value})
    if not shown or "args" not in shown or not shown["args"]:
        return None
    return _inner(shown["args"][0][1])


def _read(tool: str, args) -> dict:
    """What of a call is written down, and what of it must be in no row: ``hidden``."""
    whole = _inner(args) if isinstance(args, dict) else {}
    sends = bool(SENDS.search(_leaf(tool)))
    # A call too long to be made safe as one is made safe value by value.
    long = len(_said(whole)) > asked_calls.LONGEST // 2
    clean = _clean(whole) if whole and not long else {}
    shown = dict(_leaves(clean)) if isinstance(clean, dict) else {}
    hidden, fields, target, olds = [], [], [], {}
    amount, currency = None, ""
    leaves = list(_leaves(whole))
    addressed = any(PERSON.search(_leaf(path)) and value for path, value in leaves)
    for path, value in leaves:
        leaf, text = _leaf(path), _said(value)
        kept = KEPT_IN_MESSAGE.search(leaf)
        words = isinstance(value, (str, list)) and (
            WORDS.search(leaf) or (addressed and THEIRS.search(leaf)) or (sends and not kept) or len(text) > asked_calls.LONGEST // 2
            # What is inside a message's own field is the message's too, by whatever name.
            or (not kept and (_in(WORDS, path) or (addressed and _in(THEIRS, path)))))
        if value is None or value == "" or value == []:
            continue
        if words:
            hidden += [str(one) for one in (value if isinstance(value, list) else [value])]
            fields.append({"name": path, "chars": len(text)})
            continue
        if long and len(fields) + len(target) < 2 * FIELDS:
            alone = _named(leaf or "value", value)
            safe = None if alone is None else _said(alone)
        else:
            safe = _said(shown[path]) if path in shown else None
        if safe is None:
            # The redaction changed a name, or left no JSON: that there is a value is said, and not what.
            hidden.append(text)
            fields.append({"name": _cut(_said(_clean(path) or ""), 120), "hidden": True})
            continue
        if safe != text:
            hidden.append(text)
        if leaf in CURRENCY:
            currency = _cut(safe, 12)
        was = OLD.match(leaf)
        if was:
            olds[(path.rpartition(".")[0], was.group(1) or was.group(2))] = _cut(safe, VALUE)
            continue
        if TARGET.search(leaf) and len(safe) <= VALUE and safe == text:
            target.append(f"{path} {safe}")
            continue
        if amount is None and AMOUNT.search(leaf) and re.fullmatch(r"\s*[^\w\s]?\s*-?\d[\d,.]*\s*\w{0,3}\s*", safe):
            amount = {"name": path, "value": _cut(safe.strip(), 40)}
        fields.append({"name": path, "after": _cut(safe, VALUE)})
    # The value before stands beside its field, or above or below it in the same thing: never in another thing of the call.
    for (beside, name), old in olds.items():
        alike = [one for one in fields if _leaf(one["name"]) == name]
        mine = [one for one in alike if one["name"].rpartition(".")[0] == beside] or (
            alike if len(alike) == 1 and [held for _place, held in olds].count(name) == 1 and _same(beside, alike[0]["name"].rpartition(".")[0]) else [])
        if len(mine) == 1 and "after" in mine[0] and "before" not in mine[0]:
            mine[0]["before"] = old
        elif not alike:
            fields.append({"name": f"{beside}.{name}" if beside else name, "before": old})
    if amount and currency:
        amount["currency"] = currency
        fields = [one for one in fields if _leaf(one["name"]) not in CURRENCY]
    return {"message": int(sends), "words": sends or any("chars" in one for one in fields), "target": _cut(" · ".join(target[:6]), 2 * VALUE),
            "fields": fields[:FIELDS], "amount": amount, "hidden": [one for one in hidden if len(one) >= 4]}


def _without(text: str, hidden: list[str]) -> str:
    """An answer's words with nothing of what the row leaves out, whole or in part."""
    for one in sorted(set(hidden), key=len, reverse=True):
        text = text.replace(one, "…").replace(json.dumps(one, ensure_ascii=False)[1:-1], "…")
    for one in hidden:
        # A part of a message an App repeats: any run of its words this long.
        for start in range(0, max(len(one) - 24, 0) + 1, 12):
            part = one[start:start + 24]
            if len(part) == 24 and part in text:
                return ""
    return text


def _safe(text: str, hidden: list[str], most: int) -> str:
    clean = _clean(_without(text, hidden)) if text else ""
    return _cut(" ".join(_said(clean or "").split()), most)


# The answer.

def _answer(result):
    """What an App answered, with its own JSON read: Hermes puts the App's words under ``result``."""
    if isinstance(result, str):
        if len(result) > LONGEST_ANSWER:
            return None
        try:
            result = json.loads(result)
        except ValueError:
            return None
    if not isinstance(result, dict):
        return None
    return _inner(result)


def _error(answer) -> str:
    """The words of an answer that says the call failed, from Hermes or from the App itself."""
    if not isinstance(answer, dict):
        return ""
    for one in (answer, answer.get("result"), answer.get("structuredContent")):
        if not isinstance(one, dict):
            continue
        told = one.get("error") or one.get("errors")
        if told:
            return _said(told.get("message") or told) if isinstance(told, dict) else _said(told)
        if one.get("success") is False or one.get("ok") is False or one.get("isError") is True:
            return _said(one.get("message") or one.get("reason") or "The App said it was not done.")
    return ""


def _uncertain(answer) -> bool:
    return isinstance(answer, dict) and answer.get("outcome_uncertain") is True


def _rule(words: str) -> str:
    """The rule a refusal names, or its first sentence."""
    named = RULE.search(words)
    if named:
        return f"approvals.tools {named.group(1)}"
    return re.sub(r"^BLOCKED(?: \([^)]*\))?:?\s*", "", words).split(" Do NOT ", 1)[0].split(" Do not ", 1)[0]


def _ended(kwargs: dict, answer, sends: bool) -> tuple[str, str, bool]:
    """How the call ended, the rule or the reason, and whether the Engine's own gate refused it, so that nobody's yes stood behind it.
    An answer's own words can repeat what was sent: of a message, only the Engine's words of a refusal are kept."""
    status, kind = str(kwargs.get("status") or ""), str(kwargs.get("error_type") or "")
    told = _error(answer) or str(kwargs.get("error_message") or "")
    if status == "blocked":
        return REFUSED, _rule(told or kind), True
    if status == "cancelled":
        phase = (kwargs.get("cancellation") or {}).get("phase") if isinstance(kwargs.get("cancellation"), dict) else ""
        return (FAILED, "It was stopped before it began.", False) if phase == "not_started" else (UNKNOWN, "It was stopped before its answer came.", False)
    if status == "timeout" or _uncertain(answer) or kind == "thread_missing_result":
        return UNKNOWN, "" if sends else told, False
    if not told:
        return FAILED if status == "error" else DONE, "", False
    if GATE.search(told):
        return REFUSED, _rule(told) if not sends or ENGINE.match(told) else "", True
    if told.startswith("MCP call") and not NEVER.search(told) and LOST.search(told) and not re.search(r"HTTP \d{3}", told):
        return UNKNOWN, "" if sends else told, False
    if not NEVER.search(told) and APP_NO.search(told):
        return REFUSED, "The App refused it." if sends else f"The App: {told}", False
    return FAILED, "" if sends else told, False


def _link(answer, sends: bool) -> str:
    """Where to see what was done: the first address the App's answer names as its own."""
    for wanted in LINKS:
        for path, value in _leaves(answer):
            if path.rsplit(".", 1)[-1] == wanted and isinstance(value, str) and re.match(r"https?://[^\s/]+", value):
                try:
                    parts = urlsplit(value.strip())
                except ValueError:
                    continue
                # An address's words after "?" can be the message itself.
                return urlunsplit((parts.scheme, parts.netloc.rsplit("@", 1)[-1], parts.path, "" if sends else parts.query, ""))
    return ""


def _ids(called: list[tuple]) -> dict[str, list[str]]:
    """The ids among the values of a call, by the name each is given."""
    found: dict[str, list[str]] = {}
    for path, value in called:
        if re.search(r"(?:^|_)ids?$", _leaf(path)):
            found.setdefault(_leaf(path), []).extend(_said(one) for one in (value if isinstance(value, list) else [value]))
    return found


def _one_thing(args) -> bool:
    """Whether a call is about one thing: nowhere in it do two stand side by side, in a list or each by its name."""
    if not isinstance(args, (dict, list)):
        return True
    within = [one for one in (args.values() if isinstance(args, dict) else args) if isinstance(one, dict) or isinstance(one, list) and any(isinstance(held, (dict, list)) for held in one)]
    return len(within) < 2 and all(_one_thing(one) for one in within)


def _befores(answer, args, tool: str) -> dict[str, list]:
    """Every value an answer says was there before, by its field's name, where the answer says it of the call's own thing: what it
    is inside of is named in the call, or only wraps an answer, and an id on the way is the changed thing's: the call's ``id``, or
    the one id of what the tool's name says it changes (``campaign_id`` of ``update_campaign``), or under a tool that names no such
    thing the only id it gave, where that is not whose the thing is or where it stands (``HOLDER``)."""
    found: dict[str, list] = {}
    called = list(_leaves(args))
    names = {_leaf(part) for path, _value in called for part in path.split(".")}
    ids = _ids(called)
    changes = set(_leaf(tool).split("_"))
    told = [one for name, given in ids.items() if set(name.split("_")[:-1]) <= changes for one in given]
    own = set(ids.get("id") or told or [one for name, given in ids.items() if len(ids) == 1 and not HOLDER.search(name) for one in given])
    own = own if len(own) == 1 else set()

    def side(held: dict, names):
        return next((held[name] for name in names if name in held), None)

    def walk(value, name="", ours=True):
        if isinstance(value, list):
            for one in value:
                walk(one, name, ours)
        elif isinstance(value, dict):
            # An id under a name of its own is held to the call's under that name.
            other = any(_leaf(str(key)) in ids and _leaf(str(key)) != "id" and _said(held) not in ids[_leaf(str(key))] for key, held in value.items())
            if "id" in value:
                ours = _said(value["id"]) in own and not other
            else:
                ours = ours and not other and (_leaf(name) in WRAPS or _leaf(name) in names or name in own)
            old = side(value, OLD_SIDE)
            field = value.get("field") or value.get("name") or name
            if ours and isinstance(old, dict):
                for key, held in old.items():
                    if not isinstance(held, (dict, list)):
                        found.setdefault(_leaf(str(key)), []).append(held)
            elif ours and old is not None and isinstance(field, str) and field:
                found.setdefault(_leaf(field), []).append(old)
            for key, held in value.items():
                was = OLD.match(_leaf(str(key)))
                if ours and was and not isinstance(held, (dict, list)):
                    found.setdefault(was.group(1) or was.group(2), []).append(held)
                walk(held, str(key), ours)
    walk(answer)
    return found


def _filled(fields: list[dict], answer, hidden: list[str], args, tool: str) -> list[dict]:
    """The fields of a call with the value before each, where the answer says it, never of a message's words. Where whose value it
    is stays in doubt, as in a call about several things, none is written."""
    whole = _inner(args) if isinstance(args, dict) else {}
    if not _one_thing(whole) or any(len(set(given)) > 1 for given in _ids(list(_leaves(whole))).values()):
        return fields
    befores, names = _befores(answer, whole, tool), [_leaf(one["name"]) for one in fields]
    for one, name in zip(fields, names):
        old = _only(befores, name) if names.count(name) == 1 else None
        if old is not None and "after" in one and "before" not in one:
            # Its name says that it is a secret where nothing in the value does.
            clean = _named(name, _without(_said(old), hidden))
            if clean is not None:
                one["before"] = _cut(" ".join(_said(clean).split()), VALUE)
    return fields


# Where, and whose yes.

def _where(session: str, asker: dict) -> dict:
    by = asker["by"]
    sessions = [str(one) for one in by.get("sessions") or [session]][:SESSIONS]
    found = {"place": "chat", "place_id": sessions[0] if sessions else session, "board": "", "sessions": sessions}
    if task := os.environ.get("HERMES_KANBAN_TASK"):
        return {**found, "place": "task", "place_id": task, "board": os.environ.get("HERMES_KANBAN_BOARD") or "default"}
    if by["how"] == askers.ROUTINE and by.get("routine"):
        return {**found, "place": "routine", "place_id": str(by["routine"])}
    with contextlib.suppress(Exception):
        from gateway.session_cron import current_execution
        if run := current_execution():
            return {**found, "place": "routine", "place_id": str(run[2])}
    if by["how"] in (askers.WRITER, askers.UNKNOWN) or any(results._chats.get(one) == results.TEAM for one in sessions):
        found["place"] = "team"
    return found


def _keys(tool: str, app: str, raw: str, args) -> list[str]:
    """What the Engine asks a person about this call under: a rule of ``approvals.tools``, and an App not trusted to go unasked."""
    keys = []
    with contextlib.suppress(Exception):
        import copy
        from approval.tool_policy import _invocation_digest, evaluate_tool_policy
        from tools.arg_coercion import coerce_tool_args
        final = coerce_tool_args(tool, copy.deepcopy(args) if isinstance(args, dict) else {})
        if evaluate_tool_policy(tool, final)[0] == "ask":
            keys.append(f"tool_policy:{tool}:{_invocation_digest(tool, final)}")
    with contextlib.suppress(Exception):
        from tools.mcp.policy import _untrusted
        if _untrusted(app):
            keys.append(f"mcp:{app}/{raw}")
    return keys


def _chat() -> str:
    """The Engine's own key of the chat this call runs in, which a request of it names too."""
    with contextlib.suppress(Exception):
        from approval.context import get_current_session_key
        return str(get_current_session_key(default="") or "")
    return ""


def _yes(asker: dict, keys: list[str]) -> tuple[str, str]:
    """Whose yes a call goes on, before anybody is asked about it: what was allowed for good, or in this chat, else the message's."""
    with contextlib.suppress(Exception):
        from approval.gate import _approval_scope
        scopes = {key: _approval_scope(_chat(), key) for key in keys}
        for key, scope in scopes.items():
            if scope:
                return (STANDING if scope == "permanent" else REQUEST), key
    by = asker["by"]
    if by["how"] in (askers.PERSON, askers.WRITER):
        return MESSAGE, str(by.get("uid") or by.get("row") or by.get("writer") or "")
    return NOBODY, ""


# The hooks (__init__.py).

def before(tool: str, args, session: str, call: str, turn: str, homed) -> None:
    """A call is about to run, or to be refused: its row, ``started``. ``homed`` says the home of the profile that calls."""
    if not tool.startswith("mcp__"):
        return
    at = time.time()
    held = None
    try:
        home = homed()
        row = _row(tool, args, session, home, at, STARTED)
        if row is None:
            return
        held = {"id": row["id"], "call": call, "keys": row.pop("keys"), "chat": _chat(), "home": home, "yes": None}
        with _lock:
            _running[(session, turn, call)] = held
            while len(_running) > RUNNING:
                del _running[next(iter(_running))]
        _write(home, row)
    except Exception as error:  # noqa: BLE001 - the call goes on as it would
        if held:
            held["id"] = ""
        logger.warning("gtmworks: a call of an App was not written down as it began: %s", type(error).__name__)


def _row(tool: str, args, session: str, home: str, at: float, state: str) -> dict | None:
    app, raw, reads, marked = _marks(tool)
    if reads:
        return None
    told = _read(raw, args)
    try:
        asker = askers.asking(recall.goes_on_from(session))
    except Exception:  # noqa: BLE001 - whose message it is is not known: nobody's
        asker = {"by": {"how": askers.NOBODY, "sessions": [session]}}
    keys = _keys(tool, app, raw, args)
    yes, yes_id = _yes(asker, keys)
    return {**_blank(home, at, state), **_where(session, asker), "app": app, "tool": raw, "marked": int(marked),
            "message": told["message"], "target": told["target"], "fields": told["fields"], "amount": told["amount"],
            "yes": yes, "yes_id": yes_id, "keys": keys}


def after(tool: str, args, result, session: str, homed, tool_call_id="", turn_id="", **kwargs) -> None:
    """A call ended, or was refused before it ran: its row says how. One whose start was not written is written whole."""
    if not tool.startswith("mcp__"):
        return
    now = time.time()
    try:
        home = homed()
    except Exception as error:  # noqa: BLE001 - the call is over, and whose it was is not known
        logger.warning("gtmworks: a line of the Activity log may be missing: whose call of an App ended is not known (%s)", type(error).__name__)
        return
    with _lock:
        held = _running.pop((session, str(turn_id or ""), str(tool_call_id or "")), None)
    wrote = bool(held and held["id"])
    try:
        app, raw, reads, _marked = _marks(tool)
        if reads:
            return
        told = _read(raw, args)
        sends, answer = told["words"], _answer(result)
        state, why, gate = _ended(kwargs, answer, sends)
        done = {"ended": now, "state": state, "why": _safe(why, told["hidden"], WHY),
                "link": _safe(_link(answer, sends), told["hidden"], LINK), "fields": _filled(told["fields"], answer, told["hidden"], args, raw)}
        if wrote:
            with _opened(home) as db, db:
                db.execute("UPDATE outward_acts SET ended = ?, state = ?, why = ?, link = ?, fields = ? WHERE id = ?",
                           (now, state, done["why"], done["link"], json.dumps(done["fields"], ensure_ascii=False), held["id"]))
                # The yes again: its own write may have failed while the person's answer came.
                if yes := (NOBODY, "") if gate else held["yes"]:
                    db.execute("UPDATE outward_acts SET yes = ?, yes_id = ? WHERE id = ?", (*yes, held["id"]))
            return
        row = _row(tool, args, session, home, now - float(kwargs.get("duration_ms") or 0) / 1000, state)
        row.pop("keys")
        if held and held["yes"]:
            row["yes"], row["yes_id"] = held["yes"]
        if gate:
            row["yes"], row["yes_id"] = NOBODY, ""
        _write(home, {**row, **done})
    except Exception as error:  # noqa: BLE001 - the call is over, whatever becomes of its row
        if wrote:
            # Its row stands as started, and reads as one whose end is not known.
            logger.warning("gtmworks: how a call of an App ended was not written down: %s", type(error).__name__)
        else:
            _lost_line(home, now, error)


def _of(kwargs: dict) -> list[dict]:
    """The call a request of the Engine's asks about, in the chat it was asked in: the one it names, else the one of its rule."""
    chat = str(kwargs.get("session_key") or "")
    call, keys = str(kwargs.get("tool_call_id") or ""), {str(kwargs.get("pattern_key") or ""), *map(str, kwargs.get("pattern_keys") or ())}
    with _lock:
        here = [held for held in _running.values() if held["chat"] == chat]
        return [held for held in here if call and held["call"] == call] or [held for held in here if keys & set(held["keys"])][:1]


def asking(**kwargs) -> None:
    """A person is about to be asked: the request's own id, while the Engine still holds it."""
    with contextlib.suppress(Exception):
        from approval.gate import list_gateway_approvals
        session, key = str(kwargs.get("session_key") or ""), str(kwargs.get("pattern_key") or "")
        for one in list_gateway_approvals(session):
            if str(one.get("pattern_key")) == key:
                with _lock:
                    _asked[(session, key)] = str(one.get("request_id") or "")
                    while len(_asked) > RUNNING:
                        del _asked[next(iter(_asked))]


def answered(choice="", **kwargs) -> None:
    """A person allowed it: their answer is the call's yes."""
    session, key = str(kwargs.get("session_key") or ""), str(kwargs.get("pattern_key") or "")
    with _lock:
        request = _asked.pop((session, key), "") or key
    if str(choice) not in ("once", "session", "always"):
        return
    for held in _of(kwargs):
        held["yes"] = (REQUEST, request)
        if not held["id"]:
            continue
        try:
            with _opened(held["home"]) as db, db:
                db.execute("UPDATE outward_acts SET yes = ?, yes_id = ? WHERE id = ?", (REQUEST, request, held["id"]))
        except Exception as error:  # noqa: BLE001 - the call goes on as it would
            logger.warning("gtmworks: whose yes a call of an App has was not written down: %s", type(error).__name__)


# Read.

def listed(home: str, limit: int = NEWEST, before: int | None = None, agents: list[str] | None = None,
           since: float | None = None, until: float | None = None) -> dict:
    """The newest acts, those of ``agents`` alone when it is given, below ``before``: with how many match, how many there are of
    these Agents in all, and where the older ones start."""
    now = time.time()
    most = max(1, min(int(limit or NEWEST), MOST))
    whose, held = "at >= ?", [now - KEPT_SECONDS]
    if agents is not None:
        whose += f" AND agent IN ({', '.join('?' * len(agents))})"
        held += agents
    where, values = whose, list(held)
    for clause, value in (("at >= ?", since), ("at < ?", until)):
        if value is not None:
            where += f" AND {clause}"
            values.append(value)
    with _opened(home) as db:
        total = db.execute(f"SELECT count(*) FROM outward_acts WHERE {whose}", held).fetchone()[0]
        count = db.execute(f"SELECT count(*) FROM outward_acts WHERE {where}", values).fetchone()[0]
        if before is not None:
            # By when it was done: a row written late stands at its own time.
            where += " AND (at, seq) < (SELECT at, seq FROM outward_acts WHERE seq = ?)"
            values.append(int(before))
        rows = db.execute(f"SELECT seq, {', '.join(COLUMNS)} FROM outward_acts WHERE {where} ORDER BY at DESC, seq DESC LIMIT ?",
                          [*values, most + 1]).fetchall()
    acts = []
    for row in rows[:most]:
        act = dict(zip(("seq", *COLUMNS), row))
        for name in JSONS:
            act[name] = json.loads(act[name])
        act["marked"], act["message"] = bool(act["marked"]), bool(act["message"])
        if act["state"] == STARTED and now - act["at"] > LOST_SECONDS:
            act["state"] = UNKNOWN
        acts.append(act)
    return {"acts": acts, "count": count, "total": total, "next": acts[-1]["seq"] if len(rows) > most else None}


# The Agents' tool.

def _names() -> dict[str, str]:
    from hermes_cli import profiles
    return {str(getattr(one, "name", "")): (getattr(one, "display_name", "") or "").strip() for one in profiles.list_profiles()}


OWN = ("Only the main Agent reads what the other Agents changed outside. Leave agent out to read your own, and ask the main Agent "
       "for a colleague's.")


def schema(main: bool) -> dict:
    whose = ("what every Agent of the team, you included," if main else "what you")
    return {"name": TOOL, "description": (
        f"Read {whose} changed outside through Apps, and what was refused, newest first: when, in which chat, Task or Routine, "
        "the App and its tool, what it was done to, the fields with the value before where it is known, the amount, how it ended "
        "(done, failed, refused, or unknown when no answer came) and whose yes it was. Use it before you say what was or was not "
        "done outside. What an Agent does on its Screen or by a script is not here. The words of a message sent are not here, only their length."),
        "parameters": {"type": "object", "properties": {
            **({"agent": {"type": "string", "description": "One Agent's name, to read only its own. Leave it out for the whole team."}} if main else
               {"agent": {"type": "string", "description": "Leave it out: you read only your own."}}),
            "state": {"type": "string", "enum": [DONE, FAILED, REFUSED, UNKNOWN, STARTED], "description": "Only the ones that ended this way."},
            "days": {"type": "integer", "minimum": 1, "maximum": 396, "description": "Only the last so many days. Everything kept (13 months) when left out."},
            "before": {"type": "integer", "description": "The next value of an earlier answer, to read the older ones."},
            "limit": {"type": "integer", "minimum": 1, "maximum": MOST, "description": f"How many at most; {NEWEST} when left out."}}}}


def read(args: dict, home: str) -> dict:
    """The tool's answer. Raises ``PermissionError`` for a colleague's asked for by an Agent that is not the main one."""
    args = args if isinstance(args, dict) else {}
    here, names = Path(home).name, _names()
    wanted = str(args.get("agent") or "").strip()
    agents = None if MAIN.match(here) else [here]
    if wanted:
        folded = wanted.casefold()
        found = [profile for profile, name in names.items() if folded in (profile.casefold(), name.casefold())]
        if agents is not None and found != agents:
            raise PermissionError(OWN)
        if not found:
            raise ValueError(f"No Agent of the team is called {wanted}.")
        agents = found
    days, limit = args.get("days"), max(1, min(int(args.get("limit") or NEWEST), MOST))
    since = time.time() - int(days) * 86400 if days else None
    state, older = args.get("state"), args.get("before")
    acts: list[dict] = []
    while True:
        page = listed(home, MOST if state else limit, older, agents, since)
        kept = [act for act in page["acts"] if not state or act["state"] == state]
        cut = len(acts) + len(kept) > limit
        acts += kept[:limit - len(acts)]
        older = acts[-1]["seq"] if cut else page["next"]
        if len(acts) >= limit or older is None:
            break
    return {"acts": [_told(act, names) for act in acts], "next": older,
            "note": "What an Agent does on its Screen or by a script is not seen here."}


def _told(act: dict, names: dict[str, str]) -> dict:
    said = {"when": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(act["at"])), "agent": names.get(act["agent"]) or act["agent_name"] or act["agent"], "state": act["state"]}
    if act["state"] == MISSING:
        return {**said, "note": "A line may be missing here: what this Agent did in an App then could not be written down."}
    return {**said, "app": act["app"], "tool": act["tool"], "in": act["place"], "in_id": act["place_id"],
            **{name: act[name] for name in ("target", "fields", "amount", "link", "why") if act[name]}, "yes": act["yes"], "yes_id": act["yes_id"],
            **({} if act["marked"] else {"note": "Its maker does not say whether this tool only reads: it may have changed something."})}


def register(ctx) -> None:
    from hermes_constants import get_hermes_home
    home = str(get_hermes_home())
    ctx.register_hook("pre_approval_request", asking)
    ctx.register_hook("post_approval_response", answered)
    about = schema(bool(MAIN.match(Path(home).name)))

    def handle(args: dict, **_kwargs) -> str:
        try:
            return json.dumps({"success": True, **read(args, home)}, ensure_ascii=False)
        except (PermissionError, ValueError, TypeError) as error:
            return json.dumps({"success": False, "error": str(error)}, ensure_ascii=False)
        except Exception as error:  # noqa: BLE001 - the Agent says what could not be read
            logger.warning("gtmworks: what Agents changed outside was not read", exc_info=True)
            return json.dumps({"success": False, "error": f"It could not be read just now ({type(error).__name__}). Say so, and never guess."})

    ctx.register_tool(name=TOOL, toolset="gtmworks", schema=about, handler=handle, description=about["description"])
