"""An App added to, removed from or changed for an Agent reaching its open Conversations (#2253, #1108, ADR 0061).

The Engine builds a session's tool list when its session is made and the Engine's own reconcile tick connects a server
added to or removed from `mcp_servers` by name only: a server saved again under the same name keeps running with what it
started with, and an open Conversation keeps the tools it was built with. gtmworks therefore asks, through the plugin's
route (dashboard/plugin_api.py), once every app write is in place, that the profile's MCP servers be reloaded; the
request is kept in the profile's own plugin data (plugins/plugin_storage.py), where the gateway reads it.

The reload is made in the process that holds the profile's live servers, when no turn of that profile is in progress in
that process: at the start of a turn no other overlaps (the plugin's `pre_llm_call` hook), before it calls any tool, or as
the profile's last turn in progress ends (`on_session_end`, which the Engine fires at the end of every turn, an interrupted
or failed one included; that reload is started there and not waited for, so the turn's reply is not held up). A call of
a server another Run is making is never cut, and a turn that starts while a reload runs waits for it to finish before it
calls any tool. Turns are counted here per profile; a session runs one turn at a time, so a new turn of a session ends
any earlier one of it still counted, and a turn whose end was never told is let go after TURN_LIFE. The servers asked
for are stopped, inside that profile's own scope, the Engine's own reconcile then connects every enabled server from its
entry on disk — an added one that was never live included, and a changed one with its new definition — and the Engine's
own `reload.mcp` refresh gives the profile's cached sessions the new tools on their next turn, with no new Conversation:
the gateway's for the Runs and the Team chat (gateway/run_turn.py `_mcp_reload_refresh_cached_agents`), the management
process's for the private Conversations it runs (tui_gateway/methods_tools.py `_refresh_live_sessions`). A process that
started after the request already started its servers from the current entry; one that holds none acts the same, as its
next turn needs them. The Team chat keeps the servers its profile had when the chat was made, which the gateway's refresh
does not change, so each of its turns starts by taking the profile's servers of now (`_take_servers`, #4450). A server the
main Agent gave the profile (#1135) is asked for the same way, so the Agent's next Run has it.

A server the Engine left half connected is loaded the same way, asked for or not (#5851, ``_let_go``).
"""
from __future__ import annotations

import logging
import re
import sys
import threading
import time

# A server's name as gtmworks gives it (lib/app-catalogue.mjs appKey).
SERVER = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")
# How long a turn whose end was never told counts as in progress.
TURN_LIFE = 2 * 3600
# Between the two looks at a server marked as being connected: a pass at work is on the loop well within it.
LOOK_AGAIN = 0.2
# What this process could have started before: a request older than its start is already in its servers.
STARTED = time.time()

logger = logging.getLogger(__name__)
_guard = threading.Lock()
_homes: dict[str, threading.Lock] = {}
_turns: dict[str, dict[tuple, float]] = {}
_applied: dict[tuple, float] = {}
# Each profile's reload running now: a turn that starts meanwhile waits for it, so no Run calls a server while it is
# being stopped or connected again.
_workers: dict[str, threading.Thread] = {}
# Each profile's servers this plugin stopped whose connection has not come back yet.
_stopped: dict[str, set[str]] = {}


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS server_restarts (server TEXT PRIMARY KEY, asked REAL NOT NULL)")
    return db


def ask(server: str) -> float:
    """The profile's MCP servers asked to reload around this server; answers when it was asked."""
    if not SERVER.match(server or ""):
        raise ValueError("server")
    asked = time.time()
    db = _db()
    try:
        with db:
            db.execute("INSERT OR REPLACE INTO server_restarts VALUES (?, ?)", (server, asked))
    finally:
        db.close()
    return asked


def ask_in(home, servers) -> None:
    """Servers just given to another profile (#1135) asked to load in that profile: the request is kept in its own
    plugin data, so its gateway loads them from their entries at its next turn's start, before the turn calls any tool,
    rather than at its housekeeping minutes later."""
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override
    names = [server for server in servers if SERVER.match(server or "")]
    asked = time.time()
    token = set_hermes_home_override(str(home))
    try:
        db = _db()
        try:
            with db:
                for server in names:
                    db.execute("INSERT OR REPLACE INTO server_restarts VALUES (?, ?)", (server, asked))
        finally:
            db.close()
    finally:
        reset_hermes_home_override(token)


def pending() -> dict[str, float]:
    """Every server of the profile asked to reload, with when it was last asked."""
    db = _db()
    try:
        return {row[0]: row[1] for row in db.execute("SELECT server, asked FROM server_restarts")}
    finally:
        db.close()


def _lock(home: str) -> threading.Lock:
    with _guard:
        return _homes.setdefault(home, threading.Lock())


def _live(names: set[str]) -> set[str]:
    """Which of these servers are live in this process, under the profile scope the caller entered."""
    from tools.mcp.models import _key_name, _mcp_registry_scope, get_runtime_store
    held, scope = get_runtime_store(), _mcp_registry_scope()
    with held.lock:
        return {_key_name(key) for key, owner in held.scope_keys.items()
                if owner == scope and key in held.servers and _key_name(key) in names}


def _let_go() -> set[str]:
    """The profile's servers this process marked as being connected that nothing is connecting any more, let go of, under
    the profile scope the caller entered. The Engine starts the loop its connections run on and does not wait until it
    runs (tools/mcp/runtime.py ``_ensure_mcp_loop``): a pass a moment too early fails, and one that fails with anything but
    a timeout or an interruption keeps its marks (tools/mcp/manager.py ``_run_discovery_pass``). Every later pass then
    takes the server for one on its way, so the profile's Conversations are without that App until the Engine restarts.

    A pass over the profile's servers holds the profile's discovery lock from before its marks to its end, in whichever
    process it runs, so a mark that is there while the lock is free is nobody's. The few passes that take no lock (a
    plugin or a connector just switched on) are seen at work on the loop, where they are a moment after they mark: hence
    the two looks. A fault here never holds back the reloads that were asked."""
    try:
        return _let_go_marks()
    except Exception:  # noqa: BLE001 - the turn goes on with the servers it has; the next one looks again
        logger.warning("gtmworks: half connected MCP servers could not be looked at", exc_info=True)
        return set()


def _let_go_marks() -> set[str]:
    # Never imported here: a process that has not loaded the Engine's servers has marked none.
    models = sys.modules.get("tools.mcp.models")
    if models is None:
        return set()
    held, scope = models.get_runtime_store(), models._profile_scope()

    def marked() -> set:
        with held.lock:
            return {key for key in held.connecting if key not in held.lazy_configs and key in held.scope_keys
                    and held.scope_keys[key] == scope}

    seen = marked()
    if not seen:
        return set()
    import asyncio
    from tools.mcp.runtime import _running_loop, _try_acquire_mcp_discovery_lock
    lock = _try_acquire_mcp_discovery_lock()
    if lock is None or lock is models._LOCK_UNAVAILABLE:
        return set()
    try:
        time.sleep(LOOK_AGAIN)
        loop = _running_loop()
        if loop is not None and any(getattr(task.get_coro(), "__name__", "") == "_discover_all"
                                    for task in asyncio.all_tasks(loop)):
            return set()
        # Read again under the lock: a pass that was at work until now has taken its own marks off.
        left = seen & marked()
        with held.lock:
            held.connecting.difference_update(left)
    finally:
        lock.release()
    names = {models._key_name(key) for key in left}
    if names:
        logger.warning("gtmworks: MCP server(s) %s were left half connected by the Engine; connecting again",
                       ", ".join(sorted(names)))
    return names


def _runner():
    """The gateway of this process, or None in the management process, which runs the private Conversations. Never
    imported here: a process that has not loaded the gateway is none."""
    gateway = sys.modules.get("gateway.run")
    return gateway._gateway_runner_ref() if gateway is not None else None


def _refresh_sessions(home: str) -> None:
    """The Engine's own reload refresh: each open session of the profile in this process re-derives its tools from the
    registry, so a server added, removed or changed appears, or goes, on the Conversation's next turn with no new
    Conversation. A session's agent lives in the gateway (``_mcp_reload_refresh_cached_agents``) or, for a private
    Conversation, in the management process (``_refresh_live_sessions``), whose refresh also reads the servers the
    profile has on now. A fault is the reload's: it is asked again at the profile's next turn."""
    runner = _runner()
    if runner is not None:
        from pathlib import Path
        from gateway.session_authorities import served_profile_name
        runner._mcp_reload_refresh_cached_agents(bool(getattr(runner.config, "multiplex_profiles", False)),
                                                 served_profile_name(Path(home)))
    management = sys.modules.get("tui_gateway.server")
    if management is not None:
        management._refresh_live_sessions(home)


def _live_chat(runner, session: str):
    """The Engine's authority, the live chat of this session on the Engine's own platform, and the Agent at work in it."""
    from gateway.config import Platform
    from gateway.session_authorities import active_authority
    authority = active_authority(runner)
    for live in list(authority.sessions.values()) if authority is not None else ():
        if live.source is None or live.source.platform != Platform.LOCAL:
            continue
        entry = runner._agent_cache.get(live.route)
        agent = entry[0] if isinstance(entry, tuple) else entry
        if getattr(agent, "session_id", None) == session:
            return authority, live, agent
    return authority, None, None


def agent_of(session: str):
    """The Agent at work in a Team chat of this gateway, or None."""
    runner = _runner()
    return _live_chat(runner, session)[2] if runner is not None else None


def _take_servers(home: str, session: str) -> None:
    """The Team chat's turn that starts takes the MCP servers its profile has on now (#4450). The Engine keeps a local
    chat's `mcp_servers` as they were when the chat was made, even for one that follows its profile, and re-reads them
    only for a client of the gateway's own session socket (gateway/session_policy_refresh.py), which gtmworks is not. The
    selection is the Engine's own, worked out by that refresh's own function, so a chat made with a pick of its own keeps
    it, and one that refresh passes over is passed over here; the chat's kept policy, its model, reasoning and history are
    not touched. Called in the turn's own scope, before its first model call."""
    runner = _runner()
    if runner is None:
        return
    try:
        from pathlib import Path
        from gateway.session_local import load_profile_config
        from gateway.session_policy import SURFACES, policy_for_source, policy_turn_toolsets
        from gateway.session_policy_refresh import refreshed_policy
        from agent.tool_snapshot import refresh_agent_mcp_tools
        authority, live, agent = _live_chat(runner, session)
        if live is None:
            return
        kept = policy_for_source(runner, live.source)
        if kept.ignore_user_config or kept.source not in SURFACES:
            return
        policy, _, _ = refreshed_policy(kept, load_profile_config(Path(home)), {}, mcp_only=True)
        enabled = policy_turn_toolsets(authority, policy, policy.config(authority, secrets=False), live.source.chat_id)
        # And the plugins its Agent has now (#4564): the chat's kept policy names those of when it was made.
        from . import agent_plugins
        enabled = [*enabled, *sorted(agent_plugins.toolsets() - set(enabled))]
        if set(enabled) != set(agent.enabled_toolsets or ()):
            refresh_agent_mcp_tools(agent, enabled_override=enabled)
    except Exception:  # noqa: BLE001 - the turn goes on with the tools it has; the next one tries again
        logger.warning("gtmworks: the Team chat did not take its Agent's Apps", exc_info=True)


def _restart(home: str, wanted: dict[str, float]):
    """The asked servers stopped and every enabled server connected again from its entry, inside the profile's own
    scope, then the profile's cached agents refreshed. It runs on a thread of its own, as the Engine's housekeeping
    does, so no session's tool scope of the turn that asked is bound while the profile's connections are keyed. A request
    counts as done only once its reload finished without a fault, so a failed one is tried again; while one runs, no
    second starts for the profile. Answers the thread started, if any."""
    def work() -> None:
        try:
            from pathlib import Path
            from gateway.run import _profile_runtime_scope
            from agent.tool_snapshot import reprobe_tool_availability
            from tools.mcp.auth.flows import suppress_interactive_oauth
            from tools.mcp.models import _mcp_registry_scope
            from tools.mcp.runtime import reconcile_mcp_servers_with_config, shutdown_mcp_servers
            with _profile_runtime_scope(Path(home)):
                live = _live(set(wanted))
                # A server this plugin stopped whose connection did not come back is connected again on the retry,
                # though it is no longer live.
                with _guard:
                    stopped = set(_stopped.get(home, ()))
                if live:
                    shutdown_mcp_servers(scope=_mcp_registry_scope(), names=live)
                    with _guard:
                        _stopped.setdefault(home, set()).update(live)
                # The asked server may be new (not live here yet) or changed under its own name; the reconcile connects
                # every enabled entry that is missing and drops the ones gone from config, as the Engine's reload does.
                reprobe_tool_availability()
                with suppress_interactive_oauth():
                    reconcile_mcp_servers_with_config()
                with _guard:
                    _stopped.pop(home, None)
                logger.info("gtmworks: MCP server(s) %s loaded from their saved entry", ", ".join(sorted(set(wanted) | stopped)))
                _refresh_sessions(home)
            with _guard:
                for server, at in wanted.items():
                    _applied[(home, server)] = max(at, _applied.get((home, server), 0))
        except BaseException:  # noqa: BLE001 - the turn goes on; the request is tried again at the next start or end
            logger.warning("gtmworks: an asked MCP server reload failed", exc_info=True)
        finally:
            with _guard:
                _workers.pop(home, None)

    with _guard:
        if home in _workers:
            return None
        worker = threading.Thread(target=work, name="gtmworks-server-reload", daemon=True)
        _workers[home] = worker
    try:
        worker.start()
    except BaseException:
        with _guard:
            _workers.pop(home, None)
        raise
    return worker


def _wait_restart(home: str) -> None:
    """A reload of the profile still running is waited for: the Engine's own stop and connect have their timeouts."""
    with _guard:
        worker = _workers.get(home)
    if worker is not None:
        worker.join()


def _restart_asked(home: str, wait: bool) -> None:
    """Every server asked since this process started, and not yet loaded here, reloads, and every one the Engine left half
    connected here; the caller holds the profile's lock and has seen no turn of it in progress."""
    try:
        with _guard:
            done = dict(_applied)
        wanted = {server: at for server, at in pending().items()
                  if at >= STARTED and done.get((home, server), 0) < at}
        wanted = {**dict.fromkeys(_let_go(), 0.0), **wanted}
        if wanted:
            worker = _restart(home, wanted)
            if wait and worker is not None:
                worker.join()
    except Exception:  # noqa: BLE001 - a failed reload never stops a turn; the next start or end tries again
        logger.warning("gtmworks: an asked MCP server reload failed", exc_info=True)


def turn_started(home: str, turn: tuple) -> None:
    """A turn of the profile at `home` starts: with no other in progress, the asked servers reload before it calls any
    tool."""
    now = time.time()
    with _lock(home):
        turns = _turns.setdefault(home, {})
        for key, began in list(turns.items()):
            if now - began > TURN_LIFE or key[0] == turn[0]:
                del turns[key]
        # A reload started as the last turn ended is finished before this turn calls any tool.
        _wait_restart(home)
        if not turns:
            _restart_asked(home, wait=True)
        turns[turn] = now
    _take_servers(home, turn[0])


def turn_ended(home: str, turn: tuple) -> None:
    """A turn ends: when it was the profile's last in progress, the asked servers reload now, so the next Run starts on
    them even when the profile's Runs overlap."""
    with _lock(home):
        turns = _turns.setdefault(home, {})
        turns.pop(turn, None)
        if not turns:
            # Started, not waited for: the ending turn's reply is not held up, and the next turn waits for it.
            _restart_asked(home, wait=False)
