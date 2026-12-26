"""Giving an App the main Agent has to another Agent (#1135, spec #1124), inside the Engine, by the code the give tool and
the make tool share.

An App is an entry of a profile's ``mcp_servers`` in its ``config.yaml``; the keys its entry names by ``${NAME}`` are lines
of the profile's ``.env``; a browser sign-in's token is under ``mcp-tokens/`` (tools/mcp_oauth.py HermesTokenStorage).
What the probe measured on the pinned Engine (docs/engine-probes/copied-app.md) decides what is copied:

- an App signed in with a header key or a command server's keys: its entry and the keys it names. The copy works in the
  other profile at once and keeps working, as both profiles read the same key.
- an App with a browser sign-in: its entry only, never its token. Two profiles sharing one refresh token keep it only
  while the vendor keeps it; with a vendor that rotates it, the first to renew keeps the App and the other loses it for
  good, and either can lose. The other Agent waits for the Administrator to press Sign in for it, in the same
  Conversation (app/conversation-thread.tsx SignInLine), which gives it the App's one sign-in (app_sign_ins.py, #4449).

A command server runs in the Company's Work sandbox from its Agent's own work folder (lib/sandbox-command.mjs
sandboxServer); its copy starts in the other Agent's folder, the one line of its remote command that names it.

An App the other Agent already has, switched on, is left as it is: its own sign-in or keys are never replaced. A given App
reaches the other Agent's Runs on its next turn, an open Conversation included, with no new Conversation: the give tool
asks the plugin to reload that profile's MCP servers (servers.py, `ask_in`).

Nothing here returns a key's value or a token: an answer names Apps and states only. No value leaves the Engine.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

REFERENCE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
APP_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
WORK = "/work"
# How a command server's remote command starts in its Agent's folder (lib/sandbox-command.mjs sandboxServer).
START = re.compile(r"^builtin cd -- /work/[a-z0-9][a-z0-9_-]{0,63} ")
WORKING = "working"
SIGN_IN = "sign_in"
HAD = "had"


def _read_config(home: Path) -> dict:
    from hermes_cli.config import read_user_config_raw
    return read_user_config_raw(Path(home) / "config.yaml")


def _servers(config) -> dict:
    servers = config.get("mcp_servers") if isinstance(config, dict) else None
    return servers if isinstance(servers, dict) else {}


def named(home) -> list[str]:
    """Every App on a profile's Apps screen, switched on or off: each entry of its ``mcp_servers``, by name."""
    return [str(name) for name in _servers(_read_config(Path(home)))]


def held(home) -> list[str]:
    """The Apps a profile has: each entry of its ``mcp_servers`` that is switched on, by name, in the profile's order."""
    return [name for name, entry in _servers(_read_config(Path(home))).items()
            if isinstance(entry, dict) and entry.get("enabled") is not False and APP_NAME.match(str(name))]


def entry(home, name: str) -> dict:
    """One App's entry in a profile's ``mcp_servers`` as it is written there, its keys by ``${NAME}``; empty when it has none."""
    found = _servers(_read_config(Path(home))).get(name)
    return found if isinstance(found, dict) else {}


def browser_sign_in(entry: dict) -> bool:
    """An App signed in in a browser (OAuth), whose token renews: written ``auth: oauth`` by gtmworks's Apps screen and
    by the Engine's own server route (lib/engine/apps.mjs prepareServer, appConfig)."""
    return str(entry.get("auth") or "").lower() == "oauth" or isinstance(entry.get("oauth"), dict)


def signed_in(home, name: str) -> bool:
    """Whether a profile holds a browser sign-in of the App: a token under ``mcp-tokens/`` (tools/mcp_oauth.py
    HermesTokenStorage, ADR 0016) that is not the empty one an App turned off leaves (app_sign_ins.py ``_empty``)."""
    try:
        return json.loads((Path(home) / "mcp-tokens" / f"{name}.json").read_text(encoding="utf-8")).get("access_token") != ""
    except FileNotFoundError:
        return False
    except (OSError, ValueError, AttributeError):
        return True


def waiting(home) -> list[str]:
    """The Apps a profile has switched on whose browser sign-in has not been made yet: an entry written for a browser
    sign-in (``browser_sign_in``) and none held (``signed_in``)."""
    servers = _servers(_read_config(Path(home)))
    return [str(name) for name, entry in servers.items()
            if isinstance(entry, dict) and entry.get("enabled") is not False and APP_NAME.match(str(name))
            and browser_sign_in(entry) and not signed_in(home, str(name))]


def _moved(entry: dict, target: str) -> dict:
    """The entry as the other profile runs it: a command server's remote command starts in that Agent's own work folder."""
    copied = json.loads(json.dumps(entry))
    args = copied.get("args")
    if copied.get("command") == "ssh" and isinstance(args, list) and args and isinstance(args[-1], str):
        # The folder is read from the command itself, not from the source profile's home: a main Agent still on the
        # Engine's default profile starts its servers in /work/default.
        args[-1] = START.sub(f"builtin cd -- {WORK}/{target} ", args[-1], count=1)
    return copied


def _env_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return []


def _env_values(path: Path, names: set[str]) -> dict[str, str]:
    values = {}
    for line in _env_lines(path):
        key, sign, value = line.partition("=")
        if sign and key.strip() in names:
            values[key.strip()] = value
    return values


def _write_env(path: Path, values: dict[str, str]) -> None:
    from utils import atomic_write_text
    kept = [line for line in _env_lines(path) if line.partition("=")[0].strip() not in values]
    atomic_write_text(path, "\n".join(kept + [f"{key}={value}" for key, value in values.items()]) + "\n",
                      preserve_mode=True, create_mode=0o600)


def give(source_home, target_home, names) -> list[dict]:
    """Gives each named App of the source profile to the target profile: ``[{app, state}]``, state ``working`` (its
    entry and keys copied), ``sign_in`` (its entry only, waiting for the Administrator to sign that Agent in) or ``had`` (the target has
    it on already, left as it was). An App the source does not have is not in the answer."""
    from utils import atomic_yaml_write
    source, target = Path(str(source_home)), Path(str(target_home))
    mine = _servers(_read_config(source))
    config = _read_config(target)
    theirs = dict(_servers(config))
    given, keys = [], {}
    for name in names:
        entry = mine.get(name)
        if not isinstance(entry, dict) or entry.get("enabled") is False:
            continue
        present = theirs.get(name)
        if isinstance(present, dict) and present.get("enabled") is not False:
            given.append({"app": name, "state": HAD})
            continue
        copied = _moved(entry, target.name)
        copied.pop("enabled", None)
        if browser_sign_in(entry):
            given.append({"app": name, "state": SIGN_IN})
        else:
            keys.update(_env_values(source / ".env", set(REFERENCE.findall(json.dumps(entry)))))
            given.append({"app": name, "state": WORKING})
        theirs[name] = {**copied, "enabled": True}
    if not any(one["state"] != HAD for one in given):
        return given
    # The keys go in before the entries that read them, so the gateway never starts a server on a name its profile lacks.
    if keys:
        _write_env(target / ".env", keys)
    config["mcp_servers"] = theirs
    atomic_yaml_write(target / "config.yaml", config, sort_keys=False)
    return given
