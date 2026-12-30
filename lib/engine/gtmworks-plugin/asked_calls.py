"""The whole call a Permission request asks about (#5144), for as long as the request is open.

A rule of ``approvals.tools`` that says ``ask`` holds a tool call for a person, and the pinned Engine shows them its arguments as
JSON cut at 600 characters (approval/tool_policy.py ``_display_invocation``): the new status or budget an App's tool sets can be
past the cut. The plugin's ``pre_tool_call`` hook is run before that rule asks, so the arguments are held from there, redacted
as the Engine redacts its own text, and gtmworks reads them with the request.

A call is known by the rule key the Engine asks under, which carries a digest of its exact arguments, so arguments another
plugin changed after this one are never shown as the ones being allowed: the card then says that part is not shown. The Engine
tells its approval observers of each request as it opens and as it closes, however it closed (``pre_approval_request``,
``post_approval_response``; approval/gateway_wait.py); it tells ``on_session_prompt`` of none in a private Conversation.

Nothing is written to a disk. What is held is the process's own: a private Conversation runs in the management process, a Team
chat in the gateway, and each has its own route here. The dashboard loads these files as a package apart from the one whose
hooks run, so the place is a module of the process and not of either package."""
from __future__ import annotations

import copy
import json
import re
import sys
import threading
import types

REQUEST = re.compile(r"^[A-Za-z0-9_-]{1,120}$")
PATH = "/gtmworks/asked-call"
# Calls held between the hook and the rule's question. One nobody is asked about goes as it ends.
MOST = 200
# A call longer than this is not held: its card says that part of it is not shown.
LONGEST = 200_000

_place = sys.modules.setdefault("gtmworks_asked_calls", types.ModuleType("gtmworks_asked_calls")).__dict__
_lock = _place.setdefault("lock", threading.RLock())
# By the Engine's rule key: what is shown, and the calls of it not over yet.
_calls: "dict[str, dict]" = _place.setdefault("calls", {})
# By the Engine's id of the request: what is shown, its rule key and the session it waits in.
_open: "dict[str, dict]" = _place.setdefault("open", {})


def _shown(tool: str, args: dict) -> dict | None:
    """The call as a person reads it: each argument by its name, in the Agent's order, redacted as the Engine's own text is."""
    from agent.redact import redact_approval_display
    # The whole is redacted first, so a secret known by the name beside it is seen as one.
    whole = redact_approval_display(json.dumps(args, ensure_ascii=False, default=str), force=True)
    if len(whole) > LONGEST:
        return None
    try:
        read = json.loads(whole)
    except ValueError:
        read = None
    if not isinstance(read, dict):
        # The redaction left no JSON: its text is shown whole.
        return {"tool": tool, "text": whole}
    # Read back, an escape is its character again, so each value is made safe to show once more.
    return {"tool": tool, "args": [[redact_approval_display(name, force=True), redact_approval_display(
        value if isinstance(value, str) else json.dumps(value, ensure_ascii=False), force=True)] for name, value in read.items()]}


def hold(tool: str, args, session: str, call: str) -> None:
    """Before a call: what it will run with is held, when a rule is about to ask a person about it."""
    from approval.context import get_current_session_key
    from approval.gate import is_approved
    from approval.tool_policy import _invocation_digest, evaluate_tool_policy
    from tools.arg_coercion import coerce_tool_args
    # The rule judges the arguments as the tool receives them.
    final = coerce_tool_args(tool, copy.deepcopy(args) if isinstance(args, dict) else {})
    if evaluate_tool_policy(tool, final)[0] != "ask":
        return
    key = f"tool_policy:{tool}:{_invocation_digest(tool, final)}"
    # Allowed for the chat or for good already: it is not asked again.
    if is_approved(get_current_session_key(default=""), key):
        return
    shown = _shown(tool, final)
    if not shown:
        return
    with _lock:
        _calls.setdefault(key, {"shown": shown, "ids": []})["ids"].append((session, call))
        while len(_calls) > MOST:
            del _calls[next(iter(_calls))]


def _drop(key: str, one: "tuple[str, str]") -> None:
    _calls[key]["ids"].remove(one)
    if not _calls[key]["ids"]:
        del _calls[key]


def over(session: str, call: str) -> None:
    """A call ended with nobody asked about it, or was asked about already."""
    with _lock:
        for key in [key for key, held in _calls.items() if (session, call) in held["ids"]]:
            _drop(key, (session, call))


def _waiting(session: str) -> dict[str, str]:
    """The requests the Engine still waits on in a session: each one's id and rule key."""
    from approval.gate import list_gateway_approvals
    return {str(one.get("request_id")): str(one.get("pattern_key")) for one in list_gateway_approvals(session)}


def _sweep() -> None:
    """Forget each request the Engine no longer waits on."""
    waiting = {session: _waiting(session) for session in {one["session"] for one in _open.values()}}
    for request in [request for request, one in _open.items() if request not in waiting[one["session"]]]:
        del _open[request]


def opened(pattern_key="", session_key="", **_kwargs) -> None:
    """The Engine is about to ask a person: its request is queued, and no page has it yet."""
    with _lock:
        _sweep()
        held = _calls.get(str(pattern_key))
        if held:
            for request, key in _waiting(str(session_key)).items():
                if key == pattern_key:
                    _open[request] = {"shown": held["shown"], "session": str(session_key)}
            # From here on it is held for the request alone. The Engine names no call here, and calls of one key are the same call.
            _drop(str(pattern_key), held["ids"][0])


def closed(**_kwargs) -> None:
    """It asks no more: answered, timed out or withdrawn."""
    with _lock:
        _sweep()


def read(request: str) -> dict | None:
    """The call an open request asks about, or None when it is not held here."""
    with _lock:
        _sweep()
        found = _open.get(request)
        return found["shown"] if found else None


def register(ctx) -> None:
    ctx.register_hook("pre_approval_request", opened)
    ctx.register_hook("post_approval_response", closed)

    def wire(app, adapter) -> None:
        from aiohttp import web

        async def handle(request):
            refused = adapter._check_auth(request)
            if refused is not None:
                return refused
            asked = request.query.get("request", "")
            if not REQUEST.match(asked):
                return web.json_response({"detail": "a request is named"}, status=422)
            return web.json_response({"call": read(asked)})

        app.router.add_get(PATH, handle)

    ctx.register_platform_handler("api_server", wire)
