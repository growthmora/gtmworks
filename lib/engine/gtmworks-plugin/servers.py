"""A command server's new entry reaching an Agent that is already running (#1108, ADR 0038).

The Engine renders a server's `${…}` key references when it starts the server, and its own reconcile tick connects a
server added to or removed from `mcp_servers` by name only: a server saved again under the same name with a new key keeps
running with the old one until the gateway restarts. gtmworks therefore asks, through the plugin's route
(dashboard/plugin_api.py), once the new entry is installed, that the profile's live server of that name be restarted;
the request is kept in the profile's own plugin data (plugins/plugin_storage.py), where the gateway reads it.

The restart is made in the process that holds the live server, when no turn of that profile is in progress in that
process: at the start of a turn no other overlaps (the plugin's `pre_llm_call` hook), before it calls any tool, or as the
profile's last turn in progress ends (`on_session_end`, which the Engine fires at the end of every turn, an interrupted or
failed one included; that restart is started there and not waited for, so the turn's reply is not held up). A call of
the server another Run is making is never cut, and a turn that starts while a restart runs waits for it to finish before
it calls any tool. Turns are counted here per profile; a
session runs one turn at a time, so a new turn of a session ends any earlier one of it still counted, and a turn whose end
was never told is let go after TURN_LIFE. Only the servers asked for are stopped, inside that
profile's own scope, then the Engine's own reconcile connects them again from the entry on disk, as its housekeeping
does (gateway/run_profile_reconcile.py `_mcp_config_reconciler`). A process that started after the request, such as a
board worker, already started its servers from the new entry and does nothing; one that holds no live server of that
name does nothing either, so the dashboard's process never starts a server. A server the main Agent gave the profile
(#1135) is asked for the same way and marked as given: a process that holds it not live yet connects it from its entry,
as the Engine's own housekeeping would a little later, so the Agent's next Run has it.
"""
from __future__ import annotations

import logging
import re
import threading
import time

NAME = "gtmworks"
# A server's name as gtmworks gives it (lib/app-catalogue.mjs appKey).
SERVER = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")
# How long a turn whose end was never told counts as in progress.
TURN_LIFE = 2 * 3600
# What this process could have started before: a request older than its start is already in its servers.
STARTED = time.time()

logger = logging.getLogger(__name__)
_guard = threading.Lock()
_homes: dict[str, threading.Lock] = {}
_turns: dict[str, dict[tuple, float]] = {}
_applied: dict[tuple, float] = {}
# Each profile's restart running now: a turn that starts meanwhile waits for it, so no Run calls a server while it is
# being stopped or connected again.
_workers: dict[str, threading.Thread] = {}
# Each profile's servers this plugin stopped whose connection has not come back yet.
_stopped: dict[str, set[str]] = {}


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS server_restarts (server TEXT PRIMARY KEY, asked REAL NOT NULL)")
    # Servers given to this profile by the main Agent (#1135): connected, never restarted, and only these are connected
    # by a process that holds no live server of their name.
    db.execute("CREATE TABLE IF NOT EXISTS server_gifts (server TEXT PRIMARY KEY, asked REAL NOT NULL)")
    return db


def ask(server: str) -> float:
    """The profile's live server of this name asked to restart from its entry on disk; answers when it was asked."""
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
    """Servers just given to another profile (#1135) asked to connect in that profile: the request is kept in its own
    plugin data, so its gateway connects them from their entries at its next turn's start, before the turn calls any tool,
    rather than at its housekeeping minutes later. A server not live there yet is connected, not restarted."""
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
                    db.execute("INSERT OR REPLACE INTO server_gifts VALUES (?, ?)", (server, asked))
        finally:
            db.close()
    finally:
        reset_hermes_home_override(token)


def pending() -> dict[str, float]:
    """Every server of the profile asked to restart, with when it was last asked."""
    db = _db()
    try:
        return {row[0]: row[1] for row in db.execute("SELECT server, asked FROM server_restarts")}
    finally:
        db.close()


def gifts() -> set[str]:
    """The servers of the profile the main Agent gave it (#1135), which a process connects though it holds none live."""
    db = _db()
    try:
        return {row[0] for row in db.execute("SELECT server FROM server_gifts")}
    finally:
        db.close()


def _lock(home: str) -> threading.Lock:
    with _guard:
        return _homes.setdefault(home, threading.Lock())


def _live(names: set[str]) -> set[str]:
    """Which of these servers are live in this process, under the profile scope the caller entered."""
    from tools.mcp_tool_common import _core
    from tools.mcp_tool_scope import _key_name
    scope = _core._mcp_registry_scope()
    with _core._lock:
        return {_key_name(key) for key, owner in _core._server_scope_keys.items()
                if owner == scope and key in _core._servers and _key_name(key) in names}


def _restart(home: str, wanted: dict[str, float], given_names: frozenset = frozenset()):
    """The live servers asked for stopped and connected again from their entries, inside the profile's own scope. It runs
    on a thread of its own, as the Engine's housekeeping does, so no session's tool scope of the turn that asked is bound
    while the profile's connections are keyed. A request counts as done only once its restart finished without a fault,
    so a failed one is tried again; while one runs, no second starts for the profile. Answers the thread started, if
    any."""
    def work() -> None:
        try:
            from pathlib import Path
            from gateway.run import _profile_runtime_scope
            from tools import mcp_tool_discovery as discovery
            from tools.mcp_oauth import suppress_interactive_oauth
            from tools.mcp_tool_lifecycle import shutdown_mcp_servers
            from tools.mcp_tool_common import _core
            with _profile_runtime_scope(Path(home)):
                live = _live(set(wanted))
                # A server this plugin stopped whose connection did not come back is connected again on the retry,
                # though it is no longer live.
                with _guard:
                    stopped = set(_stopped.get(home, ()))
                if live:
                    shutdown_mcp_servers(scope=_core._mcp_registry_scope(), names=live)
                    with _guard:
                        _stopped.setdefault(home, set()).update(live)
                # A server given to this profile (#1135) that is not live here yet is connected by the reconcile; any
                # other asked server that is not live here is left alone, as before.
                given = (set(wanted) & set(given_names)) - live
                if live or stopped or given:
                    with suppress_interactive_oauth():
                        discovery.reconcile_mcp_servers_with_config()
                    with _guard:
                        _stopped.pop(home, None)
                    logger.info("gtmworks: MCP server(s) %s connected from their saved entry", ", ".join(sorted(live | stopped | given)))
            with _guard:
                for server, at in wanted.items():
                    _applied[(home, server)] = max(at, _applied.get((home, server), 0))
        except BaseException:  # noqa: BLE001 - the turn goes on; the request is tried again at the next start or end
            logger.warning("gtmworks: an asked MCP server restart failed", exc_info=True)
        finally:
            with _guard:
                _workers.pop(home, None)

    with _guard:
        if home in _workers:
            return None
        worker = threading.Thread(target=work, name="gtmworks-server-restart", daemon=True)
        _workers[home] = worker
    try:
        worker.start()
    except BaseException:
        with _guard:
            _workers.pop(home, None)
        raise
    return worker


def _wait_restart(home: str) -> None:
    """A restart of the profile still running is waited for: the Engine's own stop and connect have their timeouts."""
    with _guard:
        worker = _workers.get(home)
    if worker is not None:
        worker.join()


def _restart_asked(home: str, wait: bool) -> None:
    """Every server asked since this process started, and not yet restarted here, restarts; the caller holds the profile's
    lock and has seen no turn of it in progress."""
    try:
        with _guard:
            done = dict(_applied)
        wanted = {server: at for server, at in pending().items()
                  if at >= STARTED and done.get((home, server), 0) < at}
        if wanted:
            worker = _restart(home, wanted, frozenset(gifts()))
            if wait and worker is not None:
                worker.join()
    except Exception:  # noqa: BLE001 - a failed restart never stops a turn; the next start or end tries again
        logger.warning("gtmworks: an asked MCP server restart failed", exc_info=True)


def turn_started(home: str, turn: tuple) -> None:
    """A turn of the profile at `home` starts: with no other in progress, the asked servers restart before it calls any
    tool."""
    now = time.time()
    with _lock(home):
        turns = _turns.setdefault(home, {})
        for key, began in list(turns.items()):
            if now - began > TURN_LIFE or key[0] == turn[0]:
                del turns[key]
        # A restart started as the last turn ended is finished before this turn calls any tool.
        _wait_restart(home)
        if not turns:
            _restart_asked(home, wait=True)
        turns[turn] = now


def turn_ended(home: str, turn: tuple) -> None:
    """A turn ends: when it was the profile's last in progress, the asked servers restart now, so the next Run starts on
    them even when the profile's Runs overlap."""
    with _lock(home):
        turns = _turns.setdefault(home, {})
        turns.pop(turn, None)
        if not turns:
            # Started, not waited for: the ending turn's reply is not held up, and the next turn waits for it.
            _restart_asked(home, wait=False)
