"""An Agent profile's quick commands (#3707 closing slice), inside the Engine.

The Engine keeps quick commands in a profile's ``config.yaml`` under ``quick_commands``. It offers two types: ``alias``,
which re-dispatches to another slash command with optional fixed words, and ``exec``, which runs a shell command on the
Engine's own machine (``cli.py _run_quick_command``). gtmworks exposes aliases only (ADR 0018): a shell command never
runs from a chat, and an existing ``exec`` entry in the profile's file is left untouched. Its own ``PUT /api/config``
deep-merges and cannot delete a key, so the add and remove routes go through the plugin's own route instead
(dashboard/plugin_api.py, ADR 0039). Only a profile's own config is read and written, under one lock and an atomic write.
"""
from __future__ import annotations

import re
import threading
from pathlib import Path

NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,31}$")
TARGET = re.compile(r"^/[a-z][a-z0-9_-]{0,31}(?: [^\x00-\x1f\x7f]{1,200})?$")
_LOCK = threading.Lock()


class Invalid(ValueError):
    """The name or target is not an alias quick command."""


class Exists(Exception):
    """A quick command of that name is already configured."""


class Missing(Exception):
    """The profile or the alias quick command is not there."""


def _home(profile: str | None) -> Path:
    from hermes_cli import profiles
    name = (profile or "default").strip() or "default"
    try:
        profiles.validate_profile_name(name)
    except ValueError as error:
        raise Invalid(str(error)) from None
    if not profiles.profile_exists(name):
        raise Missing(name)
    return Path(str(profiles.get_profile_dir(name)))


def _read(home: Path) -> dict:
    from hermes_cli.config import read_user_config_raw
    config = read_user_config_raw(home / "config.yaml")
    return config if isinstance(config, dict) else {}


def _quick(config: dict) -> dict:
    held = config.get("quick_commands")
    return dict(held) if isinstance(held, dict) else {}


def _write(home: Path, config: dict) -> None:
    from utils import atomic_yaml_write
    atomic_yaml_write(home / "config.yaml", config, sort_keys=False)


def _listed(config: dict) -> list[dict]:
    out = []
    for name, entry in sorted(_quick(config).items()):
        if not isinstance(entry, dict) or entry.get("type") != "alias":
            continue
        target = entry.get("target")
        if isinstance(name, str) and NAME.match(name) and isinstance(target, str) and TARGET.match(target.strip()):
            out.append({"name": name, "target": target.strip()})
    return out


def listed(profile: str | None) -> list[dict]:
    """Every alias quick command of one profile, in name order."""
    home = _home(profile)
    with _LOCK:
        return _listed(_read(home))


def add(profile: str | None, name: object, target: object) -> dict:
    """Write one alias quick command to a profile's config.yaml; existing entries of every type are kept."""
    key = str(name or "").strip()
    value = str(target or "").strip()
    if not NAME.match(key) or not TARGET.match(value):
        raise Invalid("name and target")
    if value.split(None, 1)[0] == f"/{key}":
        raise Invalid("self alias")
    home = _home(profile)
    with _LOCK:
        config = _read(home)
        quick = _quick(config)
        if key in quick:
            raise Exists(key)
        quick[key] = {"type": "alias", "target": value}
        config["quick_commands"] = quick
        _write(home, config)
        after = _read(home)
    if not any(row["name"] == key and row["target"] == value for row in _listed(after)):
        raise RuntimeError("the Engine did not keep the quick command")
    return {"name": key, "target": value}


def remove(profile: str | None, name: str | None) -> str:
    """Delete one alias quick command; a shell entry of that name is never deleted through this route."""
    key = str(name or "").strip()
    if not NAME.match(key):
        raise Invalid("name")
    home = _home(profile)
    with _LOCK:
        config = _read(home)
        quick = _quick(config)
        held = quick.get(key)
        if not isinstance(held, dict) or held.get("type") != "alias":
            raise Missing(key)
        del quick[key]
        config["quick_commands"] = quick
        _write(home, config)
        after = _read(home)
    if key in _quick(after):
        raise RuntimeError("the Engine did not remove the quick command")
    return key
