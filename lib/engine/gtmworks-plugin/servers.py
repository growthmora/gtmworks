"""A command server's new entry reaching an Agent that is already running (#1108, ADR 0038).

The Engine renders a server's `${…}` key references when it starts the server, and its own reconcile tick connects a
server added to or removed from `mcp_servers` by name only: a server saved again under the same name with a new key keeps
running with the old one until the gateway restarts. gtmworks therefore asks, through the plugin's route
(dashboard/plugin_api.py), once the new entry is installed, that the profile's live server of that name be restarted;
the request is kept in the profile's own plugin data (plugins/plugin_storage.py), where the gateway reads it.

The restart is made in the process that holds the live server, at the start of one of the profile's turns (the plugin's
`pre_llm_call` hook), and only when no other turn of that profile is in progress in that process: a call of the server
another Run is making is never cut. A turn's start and end (`pre_llm_call`, `post_llm_call`) are counted here per
profile; a turn whose end was never told is let go after TURN_LIFE. Only the servers asked for are stopped, inside that
profile's own scope, then the Engine's own reconcile connects them again from the entry on disk, as its housekeeping
does (gateway/run_profile_reconcile.py `_mcp_config_reconciler`). A process that started after the request, such as a
board worker, already started its servers from the new entry and does nothing; one that holds no live server of that
name does nothing either, so the dashboard's process never starts a server.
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
# How long a restart may take before the turn goes on without it (an ssh connection and a server's start).
RESTART_WAIT = 120
# What this process could have started before: a request older than its start is already in its servers.
STARTED = time.time()

logger = logging.getLogger(__name__)
_guard = threading.Lock()
_homes: dict[str, threading.Lock] = {}
_turns: dict[str, dict[tuple, float]] = {}
_applied: dict[tuple, float] = {}


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS server_restarts (server TEXT PRIMARY KEY, asked REAL NOT NULL)")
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


def asked() -> dict[str, float]:
    """Every server of the profile asked to restart, with when it was last asked."""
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
    from tools.mcp_tool_common import _core
    from tools.mcp_tool_scope import _key_name
    scope = _core._mcp_registry_scope()
    with _core._lock:
        return {_key_name(key) for key, owner in _core._server_scope_keys.items()
                if owner == scope and key in _core._servers and _key_name(key) in names}


def _restart(home: str, names: set[str]) -> None:
    """The live servers of these names stopped and connected again from their entries, inside the profile's own scope.
    It runs on a thread of its own, as the Engine's housekeeping does, so no session's tool scope of the turn that
    asked is bound while the profile's connections are keyed."""
    failed: list[BaseException] = []

    def work() -> None:
        try:
            from pathlib import Path
            from gateway.run import _profile_runtime_scope
            from tools import mcp_tool_discovery as discovery
            from tools.mcp_oauth import suppress_interactive_oauth
            from tools.mcp_tool_lifecycle import shutdown_mcp_servers
            from tools.mcp_tool_common import _core
            with _profile_runtime_scope(Path(home)):
                live = _live(names)
                if not live:
                    return
                shutdown_mcp_servers(scope=_core._mcp_registry_scope(), names=live)
                with suppress_interactive_oauth():
                    discovery.reconcile_mcp_servers_with_config()
                logger.info("gtmworks: MCP server(s) %s restarted from their saved entry", ", ".join(sorted(live)))
        except BaseException as exc:  # noqa: BLE001 - the turn goes on; the request is tried again at the next turn
            failed.append(exc)

    worker = threading.Thread(target=work, name="gtmworks-server-restart", daemon=True)
    worker.start()
    worker.join(RESTART_WAIT)
    if worker.is_alive():
        raise TimeoutError("the restart did not finish")
    if failed:
        raise failed[0]


def turn_started(home: str, turn: tuple) -> None:
    """A turn of the profile at `home` starts: when no other is in progress, every server asked since this process
    started, and not yet restarted here, restarts before the turn calls any tool."""
    now = time.time()
    with _lock(home):
        turns = _turns.setdefault(home, {})
        for key, began in list(turns.items()):
            if now - began > TURN_LIFE:
                del turns[key]
        if not turns:
            try:
                wanted = {server: at for server, at in asked().items()
                          if at >= STARTED and _applied.get((home, server), 0) < at}
                if wanted:
                    _restart(home, set(wanted))
                    for server, at in wanted.items():
                        _applied[(home, server)] = at
            except Exception:  # noqa: BLE001 - a failed restart never stops the turn; the next turn tries again
                logger.warning("gtmworks: an asked MCP server restart failed", exc_info=True)
        turns[turn] = now


def turn_ended(home: str, turn: tuple) -> None:
    with _lock(home):
        _turns.get(home, {}).pop(turn, None)
