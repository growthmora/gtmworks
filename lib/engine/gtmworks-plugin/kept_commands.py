"""A command an Agent left running in the work sandbox is still the Agent's after the Engine restarts.

Hermes keeps what runs in the background in memory. After a restart it finds again what runs on its own machine
(terminal_backends/process_registry_checkpoint.py), and skips what runs in a sandbox: "in-sandbox PIDs mean nothing once the env handle is
gone". In an install every command runs there, and the sandbox does not restart with the Engine. So a render of an hour went
on, its Agent was told there is no such process, started it again beside the first, and nobody heard that either had ended.

Hermes writes what a command in the sandbox says, its number and how it ended in three files there, and reads them until it
ends (`_env_poller_loop`). So each such command is written down in the profile's home as it starts, and after a restart
Hermes's own reader is set on the same files again: `process` lists it, reads it, waits for it and stops it, and its end is
told to the chat that asked for it, also when it ended while the Engine was away.

The Engine is two processes that serve chats, each with a registry of its own. A command goes back to the one it came from.
"""
from __future__ import annotations

import json
import logging
import os
import sys
import threading
import time
from pathlib import Path

logger = logging.getLogger(__name__)
TOOLS = ("terminal", "execute_code")
SERVES = ("dashboard", "gateway")
# As long as Hermes keeps the result of one that ended (terminal_backends/process_registry_results.py).
KEPT = 7 * 24 * 60 * 60
_lock = threading.Lock()
_taken: set[str] = set()


def serving() -> str | None:
    """Which of SERVES this process is, by the command it was started with; None in any other."""
    return next((word for word in sys.argv[1:] if word in SERVES), None)


def _file(home: Path) -> Path | None:
    process = serving()
    return home / f"gtmworks-commands-{process}.json" if process else None


def _read(path: Path) -> dict[str, dict]:
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
        return kept if isinstance(kept, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(path: Path, kept: dict[str, dict]) -> None:
    from utils import atomic_json_write
    atomic_json_write(path, kept, mode=0o600)


def _over(home: Path, name: str, one: dict) -> bool:
    """Its end is written down, by Hermes, or it is older than Hermes keeps an end."""
    return (home / "logs" / "process-results" / f"{name}.json").exists() or time.time() - float(one.get("started_at") or 0) > KEPT


def left(tool: str, home: Path) -> None:
    """After a command: the ones that run in the sandbox for this profile are written down."""
    if tool not in TOOLS or (path := _file(home)) is None:
        return
    from agent.redact import redact_sensitive_text
    from terminal_backends.process_registry import _CHECKPOINT_FIELDS, process_registry as registry

    with registry._lock:
        running = [one for one in registry._running.values() if one.pid_scope == "sandbox" and not one.exited and one.env_ref is not None]
    with _lock:
        kept = _read(path)
        mine = [one for one in running if one.id not in kept and one.id not in _taken]
        if not mine:
            return
        kept = {name: one for name, one in kept.items() if not _over(home, name, one)}
        for one in mine:
            _taken.add(one.id)
            kept[one.id] = {**{field: getattr(one, field) for field in _CHECKPOINT_FIELDS},
                            "command": redact_sensitive_text(one.command, code_file=True), "folder": registry._env_temp_dir(one.env_ref)}
        _write(path, kept)


def _found(home: Path, path: Path) -> None:
    from hermes_constants import set_hermes_home_override
    from terminal_backends.process_registry import _CHECKPOINT_FIELDS, ProcessSession, process_registry as registry
    from terminal_backends.terminal_scope import build_profile_terminal_scope, set_terminal_scope
    from tools.terminal_tool import _get_env_config
    from terminal_backends.lifecycle import _create_configured_env

    # This thread's own context: the profile whose commands these are.
    set_hermes_home_override(str(home))
    set_terminal_scope(build_profile_terminal_scope(home))
    with _lock:
        kept = {name: one for name, one in _read(path).items() if not _over(home, name, one)}
        _write(path, kept)
    kept = {name: one for name, one in kept.items() if registry.get(name) is None}
    if not kept:
        return
    config = _get_env_config()
    if config["env_type"] != "ssh":
        return
    env = _create_configured_env(config, "ssh", image="", cwd="/", timeout=60, task_id=f"kept-{home.name}", host_cwd=None)
    for name, one in kept.items():
        files = [f"{one['folder']}/hermes_bg_{name}.{part}" for part in ("log", "pid", "exit")]
        there = env.execute(f"[ -s {files[1]} ] && echo there", timeout=30)["output"].strip() == "there"
        session = ProcessSession(id=name, env_ref=env, **{field: one[field] for field in _CHECKPOINT_FIELDS if field in one})
        with _lock:
            _taken.add(name)
        if there:
            registry._track_started(session, registry._env_poller_loop, f"proc-poller-{name}", (env, *files))
        else:
            # The sandbox restarted too, which ended it.
            with registry._lock:
                registry._running[name] = session
            registry._finish_exited(session, -1, reason="lost", source="backend_lost")
        logger.info("gtmworks: a background command was %s after a restart: %s", "found again" if there else "found ended", name)


def find(home: Path) -> threading.Thread | None:
    """As the plugin loads: what the Engine left running before it restarted is taken up again, beside everything else."""
    path = _file(home)
    if path is None or not path.exists():
        return None

    def work() -> None:
        try:
            _found(home, path)
        except Exception:  # noqa: BLE001 - what was not found again is as it is in Hermes: it runs on, untold
            logger.warning("gtmworks: background commands were not found again", exc_info=True)

    thread = threading.Thread(target=work, name="gtmworks-kept-commands", daemon=True)
    thread.start()
    return thread
