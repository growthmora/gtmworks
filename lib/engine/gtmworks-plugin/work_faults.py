"""What stands failed in a Company's Agents now, for its Administrators' alerts (#4440): an App whose connection is down, a
Routine whose last run failed, and an outside system's request (#4203) an Agent took and did not finish.

gtmworks's worker asks once a minute, for every profile of the Company in one call, on the gateway's own listener
(``POST /gtmworks/work-faults``, with the Engine's key), whose process holds the Apps' connections. Nothing is kept here:
each answer is read from the Engine as it stands.

- **Apps.** Hermes looks at a remote App's connection every three minutes, and at a command App's only when an Agent calls
  it, so a dropped one could be known too late for an alert within five minutes. A connection not looked at for PING_AFTER
  is therefore asked here with the Engine's own keepalive (a ``ping``), and one that does not answer is handed to the
  Engine's own reconnect, as its keepalive does. An App never signed in to is ``waiting``, not down.
- **Routines.** A job's last status and when it failed. How gtmworks shows a Routine (a look that found nothing, a pause) is
  lib/engine/routines.mjs's; this adds what that cannot tell: a run a person stopped, and why one failed.
- **Requests.** The Run each event started, in the ledger where Hermes admits it (``session_admissions``), named by a digest
  of the sender's delivery: the event, its words and the sender's own id never leave this module.

Why a Run failed is one of two words, ``account`` (an AI account out of quota or refused, by Hermes's own class of the
failure) or ``other``, with the providers it ran on. No error's text leaves this module either.

It leans on private names of the Engine, which docs/engine-probes/work-faults/run.sh runs again at each bump of the pin.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import sqlite3
import time
from datetime import datetime
from pathlib import Path

PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
REQUEST = re.compile(r"^[0-9a-f]{32}$")
PATH = "/gtmworks/work-faults"
# The most profiles one call names, and the most requests it asks after, and is told of, on each: the newest.
MOST = 1000
# How old a request's Run may be and still be told as failed: a failure found long after says nothing a person can act on.
WINDOW = 7 * 24 * 3600
# How long a connection seen well is taken to be well, and how long one ping may take. With the worker's pass each minute
# and two passes to agree, a dropped App is an alert in under four minutes.
PING_AFTER = 90.0
PING_SECONDS = 10.0
# The Engine's classes of a model call's failure (agent/error_classifier.py FailoverReason) that are the account's.
ACCOUNT = frozenset({"billing", "billing_unverified", "auth", "auth_permanent", "rate_limit", "upstream_rate_limit"})
# Its own sentences for an account that cannot be used, which that classifier has no class for (lib/engine/model-failure.mjs
# reads the same).
ACCOUNT_WORDS = re.compile(r"rejected your (?:API key|sign-in)|\bNo (?:usable |AWS |Anthropic |Azure Anthropic )?(?:credentials|API key) found"
                           r"|is not connected to any AI provider|rate-limit(?:ed|ing) ", re.I)
CONNECTED, DOWN, WAITING, UNKNOWN = "connected", "down", "waiting", "unknown"

logger = logging.getLogger(__name__)
# When each connection was last seen well, by the connection itself, and what each App was before the Engine began the
# connecting it is at now.
_well: dict[tuple, float] = {}
_settled: dict[tuple, str] = {}
# Connections a ping found gone, until the Engine has taken them down.
_dropped: set[tuple] = set()


def cause_of(reason: object, words: object, classify=None) -> str:
    """``account`` or ``other``, from Hermes's own class of the failure when it kept one, else from its words."""
    if isinstance(reason, str) and reason and reason != "unknown":
        return "account" if reason in ACCOUNT else "other"
    text = words if isinstance(words, str) else ""
    if ACCOUNT_WORDS.search(text):
        return "account"
    return "account" if text and classify is not None and classify(text) in ACCOUNT else "other"


def _named(*providers: object) -> list[str]:
    return list(dict.fromkeys(one.strip() for one in providers if isinstance(one, str) and one.strip()))


def app_state(status: str, *, held: str | None, dropped: bool, unsigned: bool) -> str:
    """One App as a person would say it. ``status`` is the Engine's own word (tools/mcp_tool_discovery.py get_mcp_status),
    ``held`` what the App was when last settled, ``dropped`` whether a connection it had is gone, ``unsigned`` whether it
    asks for a sign-in nobody has made."""
    if status in ("connected", "lazy"):
        return CONNECTED
    # A sign-in the Engine threw away is an App that was connected and is not; one never made waits for a person.
    if unsigned and held not in (CONNECTED, DOWN):
        return WAITING
    if unsigned or status == "failed" or dropped:
        return DOWN
    return (held or UNKNOWN) if status == "connecting" else UNKNOWN


def routine_faults(jobs, provider_of, classify=None) -> list[dict]:
    """Each job whose last run did not end well, or may not have (``quiet``): its id, whether a person stopped it, when, why
    and on which providers."""
    rows = []
    for job in jobs:
        status = job.get("last_status")
        well = status is None or status in ("ok", "delivery_queued")
        # A look that found nothing new (routine_looks.py) hides how the run before it ended.
        quiet = well and str(job.get("script") or "").startswith("gtmworks-look-")
        if well and not quiet:
            continue
        failure = job.get("last_failure") if isinstance(job.get("last_failure"), dict) else {}
        # A result that could not be delivered is the delivery's failure, whatever its words name.
        cause = "other" if status == "delivery_failed" else cause_of(None, job.get("last_error"), classify)
        rows.append({"id": job.get("id"), "stopped": status == "cancelled", "quiet": quiet, "cause": cause,
                     "at": _epoch(job.get("last_run_at") or failure.get("at")), "providers": provider_of(job)})
    return rows


def _epoch(value: object) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    try:
        return datetime.fromisoformat(value).timestamp() if isinstance(value, str) else None
    except ValueError:
        return None


def request_id(principal: str) -> str:
    """The name of one request: a digest of who Hermes says sent it, which holds the webhook and the delivery."""
    return hashlib.sha256(principal.encode("utf-8", "replace")).hexdigest()[:32]


def _webhook_of(principal: str, profile: str) -> str | None:
    """The webhook a principal names (gateway/platforms/webhook_ingress.py ``_prepared``: profile, platform, chat, thread and
    ``webhook:<route>``), as its Agent's page does: without the profile (webhooks.py)."""
    try:
        platform, user = (parts := json.loads(principal.removeprefix("messaging:")))[1], parts[4]
    except (ValueError, IndexError, TypeError, KeyError):
        return None
    if platform != "webhook" or not isinstance(user, str) or not user.startswith("webhook:"):
        return None
    route = user.removeprefix("webhook:")
    return route.removeprefix(f"{profile}-") or None


_RUNS = """SELECT a.seq, a.admission_id, a.principal_id, a.status, s.started_at, s.ended_at
FROM sessions s JOIN session_admissions a ON a.target_session_id = s.id
WHERE s.source = 'webhook' AND s.started_at >= ? AND a.principal_id LIKE 'messaging:%' AND """
# A Run a restart cut off is `unknown`, and Hermes never starts it again. One interrupted had nobody there to stop it.
_FAILED = "(a.status = 'unknown' OR (a.status = 'terminal' AND a.outcome IN ('failed', 'interrupted', 'rejected'))) ORDER BY a.seq DESC LIMIT 1000"
_DONE = "a.status = 'terminal' AND a.outcome = 'completed' ORDER BY a.seq"
# What came after it for the same request: the same delivery taken again.
# A person's own turn in that session is another's, and says nothing of the request.
_LATER = "SELECT status, outcome FROM session_admissions WHERE seq > ? AND principal_id = ? ORDER BY seq DESC LIMIT 1"
_WHY = """SELECT json_extract(value, '$.result.failure_reason'), json_extract(value, '$.result.error'),
json_extract(value, '$.result.provider') FROM state_meta WHERE key = ?"""


def request_faults(db, profile: str, asked, provider: str | None, *, result_key="", classify=None, now=None) -> list[dict]:
    """The requests of the last WINDOW whose Run failed, each as it stands now (``failed``, ``going`` or ``done``), and the
    `asked` ones that succeeded since. `db` is the profile's state.db, open for reading."""
    since = (time.time() if now is None else now) - WINDOW
    rows: dict[str, dict] = {}
    for seq, admission, principal, status, started, ended in db.execute(_RUNS + _FAILED, (since,)):
        webhook = _webhook_of(principal, profile)
        if webhook is None:
            continue
        later = db.execute(_LATER, (seq, principal)).fetchone()
        state = "failed" if later is None else "done" if later == ("terminal", "completed") else \
            "going" if later[0] in ("queued", "started") else "failed"
        reason, error, ran_on = db.execute(_WHY, (result_key + admission,)).fetchone() or (None, None, None)
        rows[request_id(principal)] = {"id": request_id(principal), "webhook": webhook, "state": state,
                                       "cause": "other" if status == "unknown" else cause_of(reason, error, classify),
                                       "at": ended or started, "providers": _named(provider, ran_on)}
    # One whose first Run is gone from the Engine and was sent again: only its good Run is left.
    if lost := set(asked) - rows.keys():
        for _seq, _admission, principal, *_rest in db.execute(_RUNS + _DONE, (since,)):
            if (one := request_id(principal)) in lost:
                rows[one] = {"id": one, "webhook": _webhook_of(principal, profile), "state": "done", "cause": "other",
                             "at": None, "providers": []}
    return list(rows.values())


def _connections() -> list[dict]:
    """Each App switched on in the profile whose scope the caller entered, as the Engine's own status names it, with its
    connection when it has one."""
    from hermes_constants import get_hermes_home
    from . import apps, engine_moved
    from tools.mcp_tool_discovery import _config, _owner_secret_scope, get_mcp_status
    from tools.mcp_tool_scope import _resolve_server_key
    with _owner_secret_scope():
        entries = _config._load_mcp_config()
    rows = []
    runtime = engine_moved.app_runtime()
    for told in get_mcp_status(entries):
        if told["disabled"]:
            continue
        name = told["name"]
        with runtime.lock:
            server = runtime.servers.get(_resolve_server_key(name))
        signs = str(entries[name].get("auth") or "").strip().lower() == "oauth"
        rows.append({"app": name, "status": told["status"], "server": server,
                     "unsigned": signs and not apps.signed_in(get_hermes_home(), name)})
    return rows


def _ping(connections) -> None:
    """Every one of these connections asked at once whether it is there, but for one in the middle of a call, which is. One
    that does not answer is handed to the Engine's own reconnect: its session is gone when next read, or a new one is there.
    Each comes with the home of the profile it is of, and is asked in it: an App whose access token has ended renews its
    sign-in to answer, and the Engine writes the new token in the home of whoever asked (#4551)."""
    import asyncio
    from hermes_constants import set_hermes_home_override
    from . import engine_moved
    loop = ("tools.mcp.runtime", "tools.mcp_tool_loop")
    _run_on_mcp_loop, _signal_reconnect = (engine_moved.name(one, *loop) for one in ("_run_on_mcp_loop", "_signal_reconnect"))

    async def ask(server, home) -> None:
        # gather gives each a task of its own, with whose end this ends.
        set_hermes_home_override(str(home))
        session = server.session
        if session is None or server._rpc_lock.locked() or any(not task.done() for task in server._inflight_tasks):
            return
        try:
            # A command App whose process ended says nothing and hangs a ping (mcp_tool_server_run.py).
            if server._stdio_children_dead():
                raise ConnectionError("the App's process ended")
            async with server._rpc_lock:
                await asyncio.wait_for(server._keepalive_probe(), timeout=PING_SECONDS)
            _well[(id(server), id(session))] = time.monotonic()
        except Exception as error:  # noqa: BLE001 - whatever it is, the connection did not answer
            logger.info("gtmworks: App %s did not answer a ping: %s", server.name, type(error).__name__)
            if server.session is session:
                server.mark_suspect(f"gtmworks: no answer to a ping ({type(error).__name__})")
                _dropped.add((id(server), id(session)))
                _signal_reconnect(server)

    async def every() -> None:
        await asyncio.gather(*(ask(server, home) for server, home in connections))

    if connections:
        _run_on_mcp_loop(every, timeout=PING_SECONDS * 2)


def _due(server) -> bool:
    key = (id(server), id(server.session))
    return server.session is not None and time.monotonic() - _well.get(key, 0.0) >= PING_AFTER


def _app_rows(home: str, connections: list[dict]) -> list[dict]:
    # An App switched off or removed is forgotten, so it starts anew when a person turns it on again.
    for key in [key for key in _settled if key[0] == home and key[1] not in {one["app"] for one in connections}]:
        del _settled[key]
    rows = []
    for one in connections:
        server, key = one["server"], (home, one["app"])
        session = getattr(server, "session", None)
        gone = server is not None and (id(server), id(session)) in _dropped
        dropped = gone or (server is not None and session is None and bool(server._ever_connected))
        status = "configured" if gone else one["status"] if session is None else "connected"
        state = app_state(status, held=_settled.get(key), dropped=dropped, unsigned=one["unsigned"])
        if state in (CONNECTED, DOWN, WAITING):
            _settled[key] = state
        rows.append({"app": one["app"], "state": state})
    return rows


def _routines() -> list[dict]:
    from cron.jobs import load_jobs
    from cron.scheduler_failure_copy import classify_cron_failure_reason
    main, cron = _providers()
    return routine_faults(load_jobs(), lambda job: _named(job.get("provider") or cron or main), classify_cron_failure_reason)


def _providers() -> tuple[str | None, str | None]:
    """The provider the profile's model is on, and the one its Routines run on when they name none of their own."""
    from hermes_cli.config import load_config_readonly
    config = load_config_readonly()
    model, cron = config.get("model"), config.get("cron")
    return (model.get("provider") if isinstance(model, dict) else None,
            cron.get("model_provider") if isinstance(cron, dict) else None)


def _requests(home: Path, profile: str, asked) -> list[dict]:
    from cron.scheduler_failure_copy import classify_cron_failure_reason
    from . import engine_moved
    path = home / "state.db"
    if not path.is_file():
        return []
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    try:
        return request_faults(db, profile, asked, _providers()[0], result_key=engine_moved.name("RESULT_PREFIX", "persistence.sqlite.conversation._store.terminal", "hermes_state_terminal"),
                              classify=classify_cron_failure_reason)
    finally:
        db.close()


def _part(read, *args):
    """A part that could not be read is null, which is not the same as nothing wrong."""
    try:
        return read(*args)
    except Exception as error:  # noqa: BLE001 - the other parts and the other profiles are still answered
        logger.warning("gtmworks: %s could not be read for the alerts: %s", read.__name__.strip("_"), type(error).__name__)
        return None


def asked_of(body: object) -> dict[str, list[str]]:
    """The profiles a call names, each with its open requests; ValueError when it is not one this route answers."""
    profiles = body.get("profiles") if isinstance(body, dict) else None
    if not isinstance(profiles, dict) or not 0 < len(profiles) <= MOST:
        raise ValueError("profiles")
    if not all(PROFILE.match(name) and isinstance(ids, list) and len(ids) <= MOST
               and all(isinstance(one, str) and REQUEST.match(one) for one in ids) for name, ids in profiles.items()):
        raise ValueError("profiles")
    return profiles


def answer(asked: dict[str, list[str]], config) -> dict:
    """Each profile's Apps, Routines and requests; null for a profile the Engine has not. One the gateway does not serve
    (switched off) runs nothing, so it has no App and no Routine to tell of."""
    from gateway.run import _multiplex_profile_homes, _profile_runtime_scope
    from hermes_cli.profiles import get_profile_dir
    served = {str(name) for name, _home in _multiplex_profile_homes(config)}
    homes = {name: Path(get_profile_dir(name)) for name in asked}
    told, held = {}, {}
    for name, home in homes.items():
        if not home.is_dir():
            told[name] = None
            continue
        with _profile_runtime_scope(home):
            told[name] = {"served": name in served, "routines": _part(_routines) if name in served else [],
                          "requests": _part(_requests, home, name, asked[name])}
            held[name] = _part(_connections) if name in served else []
    # A connection two profiles share is there once. It is none with a browser sign-in, which the Engine never shares.
    servers = {id(one["server"]): (one["server"], homes[name]) for name, rows in held.items() for one in rows or []
               if one["server"] is not None}
    # The connections of the Engine no longer there are forgotten with what was known of them.
    live = {(id(server), id(server.session)) for server, _home in servers.values()}
    _dropped.intersection_update(live)
    for gone in _well.keys() - live:
        del _well[gone]
    try:
        _ping([(server, home) for server, home in servers.values() if _due(server)])
    except Exception as error:  # noqa: BLE001 - the Apps then stand as the Engine last knew them
        logger.warning("gtmworks: the Apps could not be asked: %s", type(error).__name__)
    for name, rows in held.items():
        told[name]["apps"] = None if rows is None else _app_rows(str(homes[name]), rows)
    return {"profiles": told}


def register(ctx) -> None:
    def wire_work_faults(app, adapter) -> None:
        import asyncio
        from concurrent.futures import ThreadPoolExecutor
        from aiohttp import web

        # A thread of its own, never one of the gateway's, which its Agents' work needs.
        worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="gtmworks-work-faults")

        def one(asked):
            from gateway.run import _gateway_runner_ref
            return answer(asked, getattr(_gateway_runner_ref(), "config", None))

        async def handle(request):
            refused = adapter._check_auth(request)
            if refused is not None:
                return refused
            try:
                asked = asked_of(await request.json())
            except ValueError:
                return web.json_response({"detail": "profiles"}, status=422)
            return web.json_response(await asyncio.get_running_loop().run_in_executor(worker, one, asked))

        app.router.add_post(PATH, handle)

    ctx.register_platform_handler("api_server", wire_work_faults)
