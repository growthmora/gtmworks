"""What the Engine's dashboard loads the first time it is asked, loaded a little after it starts instead (#4510).

The dashboard loads its messaging platforms at the first read of any profile's variables (about 3.5 s of its one process,
gateway/platform_registry.py `plugin_entries`, by way of hermes_cli/web_server_messaging.py), and each profile's plugins at
the first read of what that profile's tools can use (about 0.4 s each, hermes_cli/plugins.py `get_plugin_manager`, one for
each home). Nobody asks as it starts, so the whole of it fell to the first person who opened Settings after an update: a
Company of 18 Agents waited twelve seconds for reads that take a quarter of one afterwards.

It is loaded by the same calls the routes make, one profile at a time, the ones used last first. After each it rests as long
as it took, so it takes no more than half of the process, and a read that comes meanwhile is answered between two.
A read that needs what is being loaded waits for that one load, which the Engine's own lock makes the same load. What fails to
load is left to the read that will need it, and says so there."""
from __future__ import annotations

import os
import threading
import time
from typing import Callable, Iterable

AFTER = 5.0
REST = 1.0


def loads(names: Iterable[str], shared: Callable[[], object], one: Callable[[str], object], *, now=time.monotonic, sleep=time.sleep) -> int:
    """Load what every profile shares, then each profile's own; answers how many profiles were loaded."""
    done = 0
    for load in (shared, *((lambda name=name: one(name)) for name in names)):
        began = now()
        try:
            load()
            done += load is not shared
        except Exception:  # noqa: BLE001 - the read that needs it loads it, and says what is wrong
            pass
        sleep((now() - began) * REST)
    return done


def latest_first(homes: "dict[str, os.PathLike | str]") -> "list[str]":
    """The profiles by when their store was last written, the newest first; one with no store yet comes last."""
    def at(name: str) -> float:
        try:
            return os.stat(os.path.join(homes[name], "state.db")).st_mtime
        except OSError:
            return 0.0
    return sorted(homes, key=lambda name: (-at(name), name))


def _platforms() -> None:
    from gateway.platform_registry import platform_registry
    from hermes_cli.plugins import discover_plugins
    discover_plugins()
    platform_registry.plugin_entries()


def _profile(name: str) -> None:
    from hermes_cli.plugins import discover_plugins
    # The profile's home and secrets only: `_profile_scope` also holds the lock every Skill read waits for.
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(name):
        discover_plugins()


def _run() -> None:
    time.sleep(AFTER)
    from hermes_cli.profiles import get_profile_dir, list_profile_names
    loads(latest_first({name: get_profile_dir(name) for name in list_profile_names()}), _platforms, _profile)


def start() -> threading.Thread:
    """Begin in the dashboard's own process, on a thread that ends with it."""
    thread = threading.Thread(target=_run, daemon=True, name="gtmworks-warm")
    thread.start()
    return thread
