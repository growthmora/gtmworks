"""An Agent's plugins from Hermes's own catalogue (#4564, spec #4560, ADR 0087, docs/engine-probes/agent-plugins.md).

Hermes has all of it: the catalogue with a pinned commit for each plugin, the download, the scan, the install into one
profile, the switch and the removal (hermes_cli/plugin_catalog.py, plugins_cmd_install.py, plugins_cmd.py). Its dashboard's
own routes for them act on the root profile alone, and load a plugin by unloading every plugin of the profile and loading
each again, gtmworks's own included, under whatever Turn is running. So this module makes the same acts for the one profile
it is asked for, and loads or unloads the one plugin that changed (``settle``), as Hermes's own plugin host does after a
crash (hermes_cli/plugin_host.py ``_restart``).

A plugin's code runs in Hermes's plugin host, a process of its own for the profile (``plugins.isolation: host``,
scripts/engine-managed.yml): one that crashes, hangs or stops its process takes no Agent with it. It is still in the Engine's
container, beside the Company's sign-ins, which the box says before anybody presses.

Two processes of the Engine run an Agent's Turns, the gateway and the management process, and each holds its own plugins. A
change is written once, then each process is asked to ``settle``: the plugins the profile's config names are loaded there and
the others are not. gtmworks asks both (lib/engine/agent-plugins.mjs) and switches a plugin off that did not load. One that is
switched on is on trial until gtmworks says it was proved (``keep``): nobody saying so in time, whatever became of the press,
the Engine switches it off by itself (``_lapse``).

Nothing is kept here. Which plugins an Agent has, at which commit and whether each is on is Hermes's own record in the
profile; whether one runs, and why not, is read from the process each time. So a plugin the Engine cannot load after an
update is named with its reason, and the other Agents never waited for it.
"""
from __future__ import annotations

import contextlib
import contextvars
import fcntl
import logging
import os
import re
import tempfile
import threading
import time
from pathlib import Path

logger = logging.getLogger(__name__)

# A plugin's name in Hermes's catalogue (hermes_cli/plugin_catalog.py).
NAME = re.compile(r"^[a-z0-9_-]{1,64}$")
SHA = re.compile(r"^[0-9a-f]{40}$")
MOST_TEXT = 300
MOST_FINDINGS = 5
MOST_KEY = 8000

# Why a plugin of the catalogue is not offered here, and is refused when it is asked for by name.
DESKTOP, PLATFORM, TERMINAL, PAYS = "desktop", "platform", "terminal", "pays"
# Why one that is offered cannot be installed.
UNKNOWN, INCOMPATIBLE, DANGEROUS, MOVED, KEYS, FAILED = "unknown", "incompatible", "dangerous", "moved", "keys", "failed"

# Paying stays a person's act. No field of the catalogue says a plugin pays, so it is read from what its own listing says it
# does: money it holds (a wallet, a stablecoin, a payment protocol) or a purchase it makes. It reads wide on purpose: a plugin
# that only looks at wallets is not offered either.
MONEY = re.compile(
    r"x402|\bmpp\b|\bl402\b|\bhttp 402\b|\bwallets?\b|\busdc\b|\bstablecoins?\b|\bprepaid cards?\b|\bpayouts?\b|\bescrow\b"
    r"|\bpay[- ]per[- ]request\b|\bcheckout links?\b|\bstripe checkout\b|\bbuys?\b|\bpurchasing\b|\bnegotiate purchases\b"
    r"|\b(?:quote and|plac(?:e|es|ing)(?: an?)?(?: \w+)?) orders?\b|\bplac(?:e|es|ing) trades?\b|\btrading (?:bots?|automation)\b"
    r"|\bbooks? (?:real )?(?:flights?|hotels?|travel)\b|\bshop for\b", re.I)
PAYING_TOOL = re.compile(r"(?:^|_)(?:pay|buy|purchase|checkout|order|wallet)(?:_|$)", re.I)
# Hermes's own calls by which a plugin's code adds one of these (hermes_cli/plugins.py PluginContext).
PLATFORM_CALLS = frozenset({"register_platform", "register_platform_handler", "register_telegram_handler",
                            "register_slack_action_handler"})
TERMINAL_CALLS = frozenset({"register_terminal_environment_provider"})
TERMINAL_WORDS = re.compile(r"\ba terminal backend\b|\bterminal backend(?: for| that|:)|\bruns? hermes'?s? terminal\b|\boutside any sandbox", re.I)
# Listings that name money and pay for nothing, each read in the catalogue of the pinned Engine: a sender of purchase events, a
# guard that keeps an Agent from wallets, a voice whose own credit is called a wallet, two ledgers and a keeper of proofs.
PAYS_NOTHING = frozenset({"bento", "blackbox", "fish-audio", "hermes-finance", "openinvest", "proofable-mcp"})


class Refused(Exception):
    """Why the act was not made: one of the words above, with Hermes's own sentence where it has one."""

    def __init__(self, why: str, said: str = ""):
        super().__init__(said or why)
        self.why, self.said = why, said


def line(text, most: int = MOST_TEXT) -> str:
    said = " ".join(str(text or "").split())
    return said if len(said) <= most else said[:most - 1].rstrip() + "…"


# --- which plugins are offered ---------------------------------------------------------------------------------------

def _pays(words, tools) -> bool:
    return bool(MONEY.search(" ".join(str(one or "") for one in words))) or any(PAYING_TOOL.search(str(one)) for one in tools)


def kept_out(entry) -> str | None:
    """Why this plugin is not offered, from its line in the catalogue; None when nothing there says so."""
    if entry.category == "desktop":
        return DESKTOP
    if entry.category == "platform":
        return PLATFORM
    if TERMINAL_WORDS.search(entry.description):
        return TERMINAL
    if entry.name not in PAYS_NOTHING and _pays((entry.name.replace("-", " "), entry.title, entry.description),
                                                entry.capabilities.provides_tools):
        return PAYS
    return None


def kept_out_by_code(name: str, tree: Path, manifest: dict) -> str | None:
    """The same, from the plugin's own files at its pinned commit: its listing need not say it."""
    from hermes_cli.plugin_isolation_audit import audit_plugin_dir
    from hermes_cli.plugins_cmd_inspect import detect_components
    if not detect_components(tree, "plugin")["agent"]:
        return DESKTOP
    calls = audit_plugin_dir(tree, manifest).ctx_methods
    if str(manifest.get("kind") or "").strip().lower() == "platform" or calls & PLATFORM_CALLS:
        return PLATFORM
    if calls & TERMINAL_CALLS:
        return TERMINAL
    tools = manifest.get("provides_tools")
    if name not in PAYS_NOTHING and _pays((manifest.get("description"),), tools if isinstance(tools, list) else ()):
        return PAYS
    return None


TAKEN = "It has the name of a plugin the Engine has already."
CHOSEN = "It is a memory store or a model provider, which is not added to an Agent this way."


def unfit(tree: Path, manifest: dict) -> str:
    """Why a plugin that may be offered could not work here, by its own files; "" when nothing says so. A plugin with the name
    of one the Engine ships would take its place, gtmworks's own included. A memory store and a model provider are started by a
    choice in the Engine's config, never by being switched on."""
    from hermes_cli.plugins import get_bundled_plugins_dir
    from hermes_cli.plugins_manifest import _manifest_kind
    name = str(manifest.get("name") or "")
    if name and any((Path(get_bundled_plugins_dir()) / place / name).is_dir() for place in ("", "platforms")):
        return TAKEN
    return CHOSEN if _manifest_kind(manifest, name, tree) in ("exclusive", "model-provider") else ""


def _allowed(name: str, tree: Path, manifest: dict) -> None:
    why = kept_out_by_code(name, tree, manifest)
    if why:
        raise Refused(why)
    said = unfit(tree, manifest)
    if said:
        raise Refused(INCOMPATIBLE, said)


def entry_of(name: str):
    """The catalogue's own line of a plugin, live when Hermes can reach it, that may be offered here."""
    from hermes_cli.plugin_catalog import get_live_catalog_entry
    from hermes_cli.plugins_cmd import PluginOperationError
    from hermes_cli.plugins_cmd_catalog import raise_if_removed, refuse_incompatible_catalog_entry
    entry = get_live_catalog_entry(name) if isinstance(name, str) and NAME.match(name) else None
    if entry is None:
        raise Refused(UNKNOWN)
    why = kept_out(entry)
    if why:
        raise Refused(why)
    try:
        raise_if_removed(entry.name, entry.repo)
        refuse_incompatible_catalog_entry(entry)
    except PluginOperationError as error:
        raise Refused(INCOMPATIBLE, line(error)) from error
    return entry


# --- what a plugin is, before anything is installed ------------------------------------------------------------------

def _specs(manifest: dict, entry) -> list[dict]:
    """The keys a plugin needs, as its manifest declares them, and any its catalogue line names beside them."""
    specs, seen = [], set()
    for one in [*(manifest.get("requires_env") or []), *(entry.capabilities.requires_env if entry else [])]:
        spec = {"name": one} if isinstance(one, str) else one if isinstance(one, dict) else {}
        name = str(spec.get("name") or "")
        if not name or name in seen:
            continue
        seen.add(name)
        specs.append({"name": name, "says": line(spec.get("description"), 160), "url": str(spec.get("url") or "")})
    return specs


def _scan(tree: Path, source: str) -> dict:
    from hermes_cli.plugins_install_scan import scan_plugin, should_allow_plugin_install
    result = scan_plugin(tree, source=source)
    allowed, _why = should_allow_plugin_install(result)
    found = [f"{one.file}{f':{one.line}' if one.line else ''}: {line(one.description, 160)}" for one in result.findings]
    more = len(found) - MOST_FINDINGS
    return {"status": "failed" if allowed is False else "warnings" if found else "passed",
            "summary": "\n".join(found[:MOST_FINDINGS] + ([f"+{more}"] if more > 0 else []))}


def look(name: str) -> dict:
    """What the box says of one plugin: read from the catalogue and from its files at the pinned commit, which are
    downloaded beside no profile, scanned as Hermes scans them at the install, and thrown away. Nothing of it is run."""
    from hermes_cli import plugins_cmd as commands
    from hermes_cli.config import get_env_value
    from hermes_cli.plugins_cmd_install import _read_manifest_for_install
    entry = entry_of(name)
    with tempfile.TemporaryDirectory(prefix="gtmworks-plugin-look-") as folder:
        clone = Path(folder) / "plugin"
        try:
            url, subdir = commands._resolve_git_url(entry.install_identifier)
            commands._clone_plugin_repo(clone, url, entry.sha, subdir)
            tree = commands._resolve_subdir_within(clone, subdir) if subdir else clone
            manifest = _read_manifest_for_install(tree)
        except (commands.PluginOperationError, ValueError) as error:
            raise Refused(FAILED, line(error)) from error
        _allowed(entry.name, tree, manifest)
        scan = _scan(tree, entry.install_identifier)
        skills = sorted(path.parent.name for path in tree.glob("skills/*/SKILL.md"))
        servers = _servers(tree)
    caps = entry.capabilities
    keys = [{**spec, "set": bool(get_env_value(spec["name"]))} for spec in _specs(manifest, entry)]
    return {"name": entry.name, "title": entry.title or _titled(entry.name), "description": line(entry.description),
            "maintainer": line(entry.maintainer, 80), "tier": entry.tier, "sha": entry.sha, "version": entry.version,
            "tools": [line(one, 80) for one in caps.provides_tools][:40], "skills": skills[:40], "servers": servers[:20],
            "scan": scan, "keys": keys}


def _titled(name: str) -> str:
    return " ".join(part.capitalize() for part in re.split(r"[-_]+", name) if part) or name


def _servers(tree: Path) -> list[str]:
    import json
    try:
        said = json.loads((tree / "mcp.json").read_text(encoding="utf-8-sig"))
        return sorted(str(one) for one in (said.get("mcpServers") or {}))
    except (OSError, ValueError, AttributeError):
        return []


# --- the plugins this process runs -----------------------------------------------------------------------------------

_settling = threading.Lock()


def _manager():
    from hermes_cli.plugins import _join_background_discovery, get_plugin_manager
    _join_background_discovery()
    manager = get_plugin_manager()
    manager.discover_and_load()
    return manager


def _wanted() -> dict:
    """The manifests of the installed plugins the profile's config has on, by Hermes's own gate."""
    from hermes_cli.plugins_discovery import (_get_disabled_plugins, _get_enabled_plugins, collect_directory_manifests,
                                              gate_manifest, resolve_manifest_winners)
    off, on = _get_disabled_plugins(), _get_enabled_plugins()
    return {key: one for key, one in resolve_manifest_winners(collect_directory_manifests()).items()
            if one.source == "user" and gate_manifest(one, off, on).action == "load"}


def _hosted(manager, manifest) -> bool:
    """Whether a plugin's code runs in the profile's plugin host: one with Python of its own."""
    from hermes_cli.plugin_isolation import ISOLATION_HOST, isolation_mode
    return not manifest.portable and isolation_mode() == ISOLATION_HOST and not manager._is_manifest_only_language_pack(manifest)


def _host(manager):
    """The profile's plugin host while its process is up."""
    host = getattr(manager, "_plugin_host_instance", None)
    return host if host is not None and host.alive else None


def _host_pid(manager) -> int | None:
    return getattr(_host(manager), "pid", None)


STOPPED = "Its process stopped."
DID_NOT_LOAD = "It did not load."
TOO_LONG = "It never finished starting."
# What Hermes says of a load whose host process ended under it (hermes_cli/plugin_host_wire.py).
HOST_ENDED = re.compile(r"plugin-host\[\d+\]|\bplugin host\b")
NOTHING = "It adds nothing here."
# What Hermes keeps of every plugin it loaded, whatever the plugin added.
NOT_ADDED = ("on_unload", "tool_override_policy")
BUYS = "It has a tool that pays for things, and paying stays a person's own act."
SIGN_IN = "Its server needs a sign-in, which a plugin cannot get here. An App with a sign-in is connected on the Apps screen."
WANTS_SIGN_IN = re.compile(r"\boauth\b|\b401\b|unauthori[sz]ed|mcp login|authenticat", re.I)


def standing() -> dict:
    """What ``settle`` answers, asked without loading anything: whether each plugin the config names still runs here."""
    from hermes_cli.plugins import _plugin_home_scope
    manager = _manager()
    with manager._discovery_lock, _plugin_home_scope(manager.home_path):
        return {key: why_not(manager, key) for key in _wanted()}


def why_not(manager, key: str) -> str:
    """Why this process does not run the plugin, in the Engine's words, or "" when it does."""
    loaded = manager._plugins.get(key)
    if loaded is None:
        return DID_NOT_LOAD
    if loaded.error or not loaded.enabled:
        said = str(loaded.error or DID_NOT_LOAD)
        return STOPPED if HOST_ENDED.search(said) else TOO_LONG if "timed out" in said else line(said)
    # What neither its listing nor its manifest named is known once it is loaded.
    if key not in PAYS_NOTHING and any(PAYING_TOOL.search(str(one)) for one in loaded.tools_registered):
        return BUYS
    if not [one for one in manager._ownership_ledger.get(key, ()) if getattr(one, "active", True) and one.kind not in NOT_ADDED]:
        return NOTHING
    if _hosted(manager, loaded.manifest):
        return "" if _host(manager) else STOPPED
    return _shut_server(manager, key)


def _shut_server(manager, key: str) -> str:
    """Why a server of tools the plugin brings did not connect, or "" (one not asked yet included)."""
    from tools.mcp.manager import get_mcp_status
    mine = {name for name, owner in manager.get_portable_mcp_server_plugins().items() if owner == key}
    for one in get_mcp_status() if mine else ():
        said = str(one.get("error") or "")
        if one.get("name") in mine and (one.get("status") == "failed" or one.get("needs_auth")):
            return SIGN_IN if one.get("needs_auth") or WANTS_SIGN_IN.search(said) else line(said or "Its server did not connect.")
    return ""


def _fresh_host(manager, wanted: dict) -> None:
    """The plugin host ended where the one that is up cannot serve what the profile names now, so that the next load starts
    another: a plugin that never came back from its own start left its thread in there, and a Python package or a key that
    arrived with a plugin is seen only by a process started after it. Ended for good once no plugin needs it."""
    from hermes_cli.plugins_loader import missing_python_dependencies
    host = _host(manager)
    stuck = [key for key, one in list(manager._plugins.items()) if one.manifest.source == "user" and key not in wanted
             and "timed out" in str(one.error or "")]
    for key in stuck:
        manager.unload(key)
    if host is None:
        return
    new = [one for key, one in wanted.items() if key not in manager._plugins or not manager._plugins[key].enabled]
    if (stuck or any(missing_python_dependencies(one) for one in new) or _lacks_key(host, [one for one in new if _hosted(manager, one)])
            or not any(_hosted(manager, one) for one in wanted.values())):
        _calls_ended(host, len(stuck))
        host.shutdown()


def _lacks_key(host, new: list) -> bool:
    """Whether a plugin about to be loaded needs a key the host was not started with: its process has the keys of its start."""
    from hermes_cli.config import get_env_value
    from hermes_cli.plugin_catalog import get_catalog_entry
    needs = {spec["name"] for one in new for spec in _specs({"requires_env": one.requires_env}, get_catalog_entry(one.name))}
    now = {name: value for name in needs if (value := get_env_value(name))}
    if not now:
        return False
    try:
        rows = Path(f"/proc/{host.pid}/environ").read_bytes().split(b"\0")
    except OSError:
        return True
    had = dict(os.fsdecode(row).split("=", 1) for row in rows if b"=" in row)
    return any(had.get(name) != value for name, value in now.items())


# How long a call of another plugin's tool, already at work in the host, is waited for before the host is ended.
MOST_WAIT = 20.0


def _calls_ended(host, never: int = 0) -> None:
    """``never``: the calls that will not end, the start of each stuck plugin being one."""
    until = time.monotonic() + MOST_WAIT
    channel = getattr(host, "_channel", None)
    while channel is not None and len(channel._pending) > never and time.monotonic() < until:
        time.sleep(0.05)


def settle(again: str = "") -> dict:
    """This process made to run the plugins the profile's config names, and no other: ``{key: why it does not run, or ""}``.
    Only a plugin that changed is touched. ``again`` names one to load anew though it runs, as its switch was turned."""
    from hermes_cli.plugins import _plugin_home_scope
    from hermes_cli.plugins_manifest import resolve_plugin_load_order
    manager = _manager()
    with _settling:
        with manager._discovery_lock, _plugin_home_scope(manager.home_path):
            wanted = _wanted()
            before = frozenset(key for key, one in manager._plugins.items() if not one.error and not one.deferred)
            gone = [key for key, one in list(manager._plugins.items()) if one.manifest.source == "user" and key not in wanted
                    and key in before]
            for key in gone:
                manager.unload(key)
            _fresh_host(manager, wanted)
            # The host each plugin is in, by its process: the one that was up holds those that were loaded.
            up, places, new = _host_pid(manager), {}, []

            def load(key: str) -> None:
                if key in manager._plugins:
                    manager.unload(key)
                manager._load_plugin(wanted[key])
                places[key] = _host_pid(manager)

            for key in resolve_plugin_load_order(wanted):
                there = manager._plugins.get(key)
                places[key] = up
                if there is None or there.error or not there.enabled or key == again or (up is None and _hosted(manager, there.manifest)):
                    load(key)
                    new.append(key)
            # One that ended the host as it started took the others along: they are started again in the next one.
            for key, place in list(places.items()):
                if _hosted(manager, wanted[key]) and manager._plugins[key].enabled and place != _host_pid(manager):
                    load(key)
        if new:
            manager._notify_plugin_loaded(before)
        _told(manager, [key for key in new if manager._plugins[key].enabled], gone)
        return standing()


# --- a plugin on trial -----------------------------------------------------------------------------------------------

# How long a plugin that was switched on may wait for gtmworks to say it was proved: longer than the longest proof
# (lib/engine/agent-plugins.mjs: two questions and the answer, 60 s each).
TRIAL = 240.0
_trying: dict[tuple[str, str], tuple[float, threading.Timer]] = {}
_timing = threading.Lock()


def _records():
    """gtmworks's own notes on the profile's plugins, in its plugin data there. ``plugin_keys``: the names of the keys typed in
    each plugin's box, which its removal takes away; a key the Agent had before has no field in the box, so it is never among
    them, and no value is ever here. ``plugin_trials``: the plugins switched on and not proved yet, and until when."""
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS plugin_keys (plugin TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (plugin, name))")
    db.execute("CREATE TABLE IF NOT EXISTS plugin_trials (plugin TEXT PRIMARY KEY, until REAL NOT NULL)")
    return db


def trials() -> dict[str, float]:
    """The plugins on trial, by their names in the catalogue, and until when."""
    with contextlib.closing(_records()) as db:
        return dict(db.execute("SELECT plugin, until FROM plugin_trials"))


def _try(name: str, until: float | None) -> None:
    """A plugin put on trial, or its trial over with ``None``."""
    with contextlib.closing(_records()) as db, db:
        db.execute("DELETE FROM plugin_trials WHERE plugin = ?", (name,))
        if until is not None:
            db.execute("INSERT INTO plugin_trials VALUES (?, ?)", (name, until))


@contextlib.contextmanager
def _turning():
    """The profile's plugins turned by one caller at a time, in the gateway and the management process alike: a plugin's trial
    and its switch in the config are two writes, and nobody else comes between them (#5258). Not to be entered twice."""
    from hermes_constants import get_hermes_home
    path = Path(get_hermes_home()) / "plugin-data" / "gtmworks" / "plugins.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a") as held:
        fcntl.flock(held, fcntl.LOCK_EX)
        try:
            yield
        finally:
            # Said, not left to the closing: a process forked meanwhile has this file open too, and would hold the lock on.
            fcntl.flock(held, fcntl.LOCK_UN)


def keep(name: str) -> dict:
    """gtmworks proved the plugin, so it stays. ``kept`` is False for one the Engine gave up first."""
    with _turning(), contextlib.closing(_records()) as db, db:
        return {"name": name, "kept": db.execute("DELETE FROM plugin_trials WHERE plugin = ? AND until > 0", (name,)).rowcount > 0}


def _watch() -> None:
    """A clock in this process for each plugin of the profile on trial. The gateway and the management process each have one, as
    each runs the plugin."""
    from hermes_constants import get_hermes_home
    home = str(get_hermes_home())
    # Read under the lock: a trial read before it could be over, its clock gone, by the time a clock is started for it.
    with _timing:
        for name, until in trials().items():
            clock_until, clock = _trying.get((home, name), (0.0, None))
            # One clock for one ``until``: a plugin tried again gets a new one, though its old clock is ending right now. One
            # on record as 0 is being switched off, by its clock here or in the other process.
            if clock is not None and clock.is_alive() and until in (clock_until, 0):
                continue
            if clock is not None:
                clock.cancel()
            clock = threading.Timer(max(1.0, until - time.time()), contextvars.copy_context().run, (_lapse, home, name, until))
            clock.daemon = True
            _trying[(home, name)] = (until, clock)
            clock.start()


def _lapse(home: str, name: str, until: float) -> None:
    """The trial of a plugin nobody proved ends: it is switched off, and this process rid of it. One proved, removed or tried
    again meanwhile is left as it is. ``until``: the clock's own, which stays in ``_trying`` until the plugin is off, so that
    another plugin's clock starts no second one for it (#5255)."""
    try:
        try:
            with _turning():
                with contextlib.closing(_records()) as db, db:
                    due = db.execute("UPDATE plugin_trials SET until = 0 WHERE plugin = ? AND until <= ?", (name, time.time())).rowcount
                if due:
                    logger.warning("gtmworks: the plugin %s was not proved in time, so it is switched off", name)
                    _switch(name, False)
            settle()
        finally:
            with _timing:
                if _trying.get((home, name), (None, None))[0] == until:
                    del _trying[(home, name)]
        _watch()
    except Exception:  # noqa: BLE001 - its trial is still on record: the next question about the plugins tries again
        logger.warning("gtmworks: a plugin's trial was not ended", exc_info=True)


def _told(manager, new: list[str], gone: list[str]) -> None:
    """The profile's open chats in this process given what the new plugins add, and rid of what the gone ones had."""
    from hermes_cli.plugins_activation import plugin_activation_summary
    from hermes_cli.plugins_activation_live import connect_plugin_mcp, live_notice, plugin_skills
    from tools.mcp.auth.flows import suppress_interactive_oauth
    if not new and not gone:
        return
    home = str(manager.home_path)
    try:
        # A server that wants a sign-in is never waited on for one: nobody is at a browser of the Engine's.
        with suppress_interactive_oauth():
            if gone:
                from tools.mcp.runtime import reconcile_mcp_servers_with_config
                reconcile_mcp_servers_with_config()
                _refresh(home, "", "")
            for key in new:
                said = plugin_activation_summary(manager, key)
                said["live_now"] = {"mcp_servers": connect_plugin_mcp(said, manager.get_portable_mcp_servers()), "skills": plugin_skills(key)}
                _refresh(home, key, live_notice({**said, "deferred": {}}))
    except Exception:  # noqa: BLE001 - the plugin runs; a chat that did not hear of it does at its next start
        logger.warning("gtmworks: the open chats did not take a change of plugins", exc_info=True)


def _refresh(home: str, key: str, note: str) -> None:
    import sys
    from agent.tool_snapshot import refresh_agent_mcp_tools
    management = sys.modules.get("tui_gateway.server")
    if management is not None:
        management.refresh_plugin_sessions(Path(home), key, note)
    gateway = sys.modules.get("gateway.run")
    runner = gateway._gateway_runner_ref() if gateway is not None else None
    if runner is None:
        return
    from gateway.session_authorities import served_profile_name
    from gateway.run_turn import _session_key_namespace
    prefix = _session_key_namespace(served_profile_name(Path(home))) + ":" if getattr(runner.config, "multiplex_profiles", False) else ""
    with runner._agent_cache_lock:
        agents = [entry[0] if isinstance(entry, tuple) else entry for name, entry in list(runner._agent_cache.items())
                  if str(name).startswith(prefix)]
    for agent in agents:
        if agent is not None and getattr(agent, "platform", "") != "webhook":
            refresh_agent_mcp_tools(agent, enabled_override=sorted({*(agent.enabled_toolsets or ()), *toolsets()}), preserve_prefix=True)


def toolsets() -> set[str]:
    """The toolsets the profile's installed plugins added in this process: their tools', and their MCP servers'."""
    from hermes_cli.plugins import get_plugin_manager
    from tools.registry import registry
    manager = get_plugin_manager()
    mine = {key for key, one in manager._plugins.items() if one.manifest.source == "user" and one.enabled}
    names = {registry.get_toolset_for_tool(tool) for key in mine for tool in manager._plugins[key].tools_registered}
    return {one for one in names if one} | {server for server, owner in manager.get_portable_mcp_server_plugins().items() if owner in mine}


NOT_OUTSIDE = "A plugin's tool is not used in work an outside system's event started. Answer with what you can read."


def outside(tool: str) -> str | None:
    """Why this call is refused, for a tool one of the installed plugins added, in the Run an outside system's event started
    (ADR 0078): anyone who can send that event writes part of its prompt, so it reads and answers and no more. Hermes gives a
    plugin's tools to every kind of Run that does not name them, and a plugin's name is known only once it is installed. A Run
    of a webhook an Administrator gave full power has them, as a Routine's has (#5330)."""
    from agent.subagent_lifecycle import get_active_subagent_parent
    parent = get_active_subagent_parent()
    if getattr(parent, "platform", "") != "webhook":
        return None
    try:
        from . import webhooks
        if webhooks.full_run(getattr(parent, "_user_id", None)):
            return None
        from tools.registry import registry
        return NOT_OUTSIDE if registry.get_toolset_for_tool(tool) in toolsets() else None
    except Exception:  # noqa: BLE001 - whose tool it is could not be read: in such a Run it is refused
        logger.warning("gtmworks: whose tool an outside event's Run called was not read", exc_info=True)
        return NOT_OUTSIDE


# --- the acts, for the profile whose scope the caller entered ---------------------------------------------------------

def folder_of(name: str) -> Path | None:
    """The folder of an installed plugin, by its name in the catalogue."""
    from hermes_cli.plugins_cmd import _catalog_installed_dir
    return _catalog_installed_dir(name) if isinstance(name, str) and NAME.match(name) else None


def key_of(tree: Path) -> str:
    """The name the profile's config lists an installed plugin by."""
    from hermes_cli.plugins_cmd import _read_manifest
    return str(_read_manifest(tree).get("name") or tree.name)


def held() -> list[dict]:
    """Every plugin of the catalogue the profile has, by Hermes's own records: what it is and whether it is switched on."""
    from hermes_cli import plugins_cmd as commands
    from hermes_cli.config import get_env_value
    from hermes_cli.plugin_catalog import get_catalog_entry
    from hermes_cli.plugins_cmd_catalog import catalog_install_record
    from hermes_constants import get_hermes_home
    from pm.plugins_state import RECORD, read_home_selection
    on = commands._get_enabled_set()
    # What the Engine's own update switched off because it no longer fits, and why (pm/plugin_eviction.py). It is switched on
    # again by a later update that it fits.
    config = (read_home_selection(get_hermes_home()) or {}).get("plugins") or {}
    updated = config.get(RECORD) if isinstance(config.get(RECORD), dict) else {}
    rows = []
    for folder in commands._read_install_metadata():
        tree = commands._plugins_dir() / str(folder)
        record = catalog_install_record(tree) if tree.is_dir() else None
        if not record:
            continue
        name, key, manifest = str(record.get("catalog_name") or ""), key_of(tree), commands._read_manifest(tree)
        # The catalogue as this Engine shipped it names the plugin and its keeper without a call out; the record holds the rest.
        entry = get_catalog_entry(name)
        rows.append({"name": name, "key": key, "title": (entry.title if entry else "") or _titled(name),
                     "description": line((entry.description if entry else "") or manifest.get("description")),
                     "version": str(manifest.get("version") or ""), "tier": str(record.get("tier") or "community"),
                     "maintainer": line(entry.maintainer, 80) if entry else "", "sha": str(record.get("sha") or ""), "on": key in on,
                     "why": line((updated.get(key) or {}).get("reason")) if key not in on and isinstance(updated.get(key), dict) else "",
                     "missing": [one["name"] for one in _specs(manifest, entry) if not get_env_value(one["name"])]})
    return sorted(rows, key=lambda one: one["title"].casefold())


NO_PACKAGES = "The Python packages it needs could not be put on the Engine."


def _drop_keys(plugin: str) -> None:
    """The keys typed for a plugin that was removed, taken out of the Agent's own keys unless another plugin's box had them too."""
    from hermes_cli.config import remove_env_value
    with contextlib.closing(_records()) as db, db:
        mine = [row[0] for row in db.execute("SELECT name FROM plugin_keys WHERE plugin = ?", (plugin,))]
        db.execute("DELETE FROM plugin_keys WHERE plugin = ?", (plugin,))
        left = {row[0] for row in db.execute("SELECT name FROM plugin_keys")}
    for name in mine:
        if name not in left:
            remove_env_value(name)


def _keep_keys(plugin: str, keys: dict, declared: set[str]) -> None:
    from hermes_cli.config import save_env_value, validate_env_var_name_for_write
    for name, value in keys.items():
        if name not in declared or not isinstance(value, str) or len(value) > MOST_KEY or any(ord(one) < 32 for one in value):
            raise Refused(KEYS)
        try:
            validate_env_var_name_for_write(name)
        except ValueError as error:
            raise Refused(KEYS) from error
    given = {name: value for name, value in keys.items() if value}
    with contextlib.closing(_records()) as db, db:
        db.executemany("INSERT OR IGNORE INTO plugin_keys VALUES (?, ?)", [(plugin, name) for name in given])
    for name, value in given.items():
        save_env_value(name, value)


def install(name: str, sha: str, keys: dict) -> dict:
    """The plugin put into the profile at the commit its box showed, its keys kept and the plugin switched on. It is loaded
    nowhere yet (``settle``). Hermes downloads, scans and records it; a plugin its scan calls dangerous stops here."""
    from hermes_cli import plugins_cmd as commands
    from hermes_cli.plugins_cmd_catalog import install_catalog_entry
    entry = entry_of(name)
    if sha != entry.sha:
        raise Refused(MOVED)
    declared: set[str] = set()

    def guard(manifest: dict, tree: Path) -> None:
        # Before Hermes scans the files and before one of them is in the profile.
        _allowed(entry.name, tree, manifest)
        declared.update(one["name"] for one in _specs(manifest, entry))
        if set(keys) - declared:
            raise Refused(KEYS)

    tree = folder_of(name)
    if tree is None:
        try:
            tree, _manifest, _installed = install_catalog_entry(entry, force=False, assume_deps_consent=True,
                                                                inspected_sha=entry.sha, before_swap=guard)
        except commands.PluginScanBlocked as error:
            raise Refused(DANGEROUS) from error
        except (commands.PluginOperationError, ValueError) as error:
            raise Refused(FAILED, line(error)) from error
    else:
        declared.update(one["name"] for one in _specs(commands._read_manifest(tree), entry))
    try:
        _keep_keys(name, keys, declared)
        switch(name, True)
    except Refused:
        remove(name)
        raise
    return {"name": name, "key": key_of(tree)}


def switch(name: str, on: bool) -> dict:
    """An installed plugin switched on, on trial until ``keep``, or off, in the profile's config."""
    with _turning():
        said = _switch(name, on)
    if on:
        _watch()
    return said


def _switch(name: str, on: bool) -> dict:
    """``switch``, for a caller that is ``_turning`` already."""
    from hermes_cli import plugins_cmd as commands
    from hermes_cli.plugins_admission import AdmissionRefused
    from hermes_cli.plugins_cmd_catalog import refuse_if_installed_removed
    tree = folder_of(name)
    if tree is None:
        raise Refused(UNKNOWN)
    key = key_of(tree)
    if on:
        from hermes_cli.plugin_catalog import get_catalog_entry
        entry = get_catalog_entry(name)
        why = kept_out(entry) if entry else None
        if why:
            raise Refused(why)
        _allowed(name, tree, commands._read_manifest(tree))
        try:
            refuse_if_installed_removed(key, tree)
        except commands.PluginOperationError as error:
            raise Refused(INCOMPATIBLE, line(error)) from error
    # On trial before it is on, and until it is off, so that no moment has it on and unwatched.
    if on:
        _try(name, time.time() + TRIAL)
    try:
        commands._activate_key(key, enable=on)
    except AdmissionRefused as error:
        if on:
            _try(name, None)
        # What Hermes's resolver prints is for its own log; a plugin that stands in the way of this one is named.
        raise Refused(FAILED, NO_PACKAGES if str(error).startswith("venv:") else line(error)) from error
    if not on:
        _try(name, None)
    return {"name": name, "key": key}


def remove(name: str) -> dict:
    """An installed plugin's files, record and switch taken out of the profile, by Hermes's own removal, and the keys typed in
    its box with them."""
    from hermes_cli.plugins_cmd import dashboard_remove_user_plugin
    with _turning():
        tree = folder_of(name)
        if tree is None:
            raise Refused(UNKNOWN)
        key = key_of(tree)
        said = dashboard_remove_user_plugin(tree.name)
        if not said.get("ok"):
            raise Refused(FAILED, line(said.get("error")))
        _try(name, None)
        _drop_keys(name)
    return {"name": name, "key": key}


# --- the routes ------------------------------------------------------------------------------------------------------

# A Company's main Agent or an Agent; never the root profile or a shared space, where no Agent works.
PROFILE = re.compile(r"^(co|ag)-[0-9a-f]{32}$")
ROUTE = "/gtmworks/agent-plugins"


def act(body: dict) -> dict:
    """One act on the profile whose scope the caller entered, written once: each process then settles by itself."""
    what, name = body.get("act"), body.get("name")
    if what in ("settle", "standing"):
        runs = settle(str(body.get("again") or "")) if what == "settle" else standing()
        if runs:
            _watch()
        return {"runs": runs}
    if what == "list":
        runs, trying = standing(), trials()
        return {"plugins": [{**one, "why": runs.get(one["key"], "") if one["on"] else one["why"], "trying": one["name"] in trying} for one in held()]}
    if not isinstance(name, str) or not NAME.match(name):
        raise Refused(UNKNOWN)
    if what == "install":
        keys = body.get("keys") or {}
        if not isinstance(keys, dict) or len(keys) > 20 or not SHA.match(str(body.get("sha") or "")):
            raise Refused(KEYS)
        return install(name, body["sha"], keys)
    if what == "switch" and isinstance(body.get("on"), bool):
        return switch(name, body["on"])
    if what == "keep":
        return keep(name)
    if what == "remove":
        return remove(name)
    raise ValueError("act")


def register(ctx) -> None:
    """The gateway's own way to ``settle``, on its listener behind the Engine's key: the process that runs the Team chats
    and the Runs holds plugins of its own. And the clock again of a plugin on trial when the process started."""
    try:
        from hermes_cli.plugins_cmd import _read_install_metadata
        if _read_install_metadata():
            _watch()
    except Exception:  # noqa: BLE001 - the next question about the plugins starts it
        logger.warning("gtmworks: the plugins on trial were not read", exc_info=True)

    def wire_agent_plugins(app, adapter) -> None:
        import asyncio
        from concurrent.futures import ThreadPoolExecutor
        from aiohttp import web

        workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="gtmworks-plugins")

        def settled(profile: str, body: dict) -> dict:
            from gateway.run import _profile_runtime_scope
            from hermes_cli.profiles import get_profile_dir
            home = Path(get_profile_dir(profile))
            if not home.is_dir():
                raise ValueError("profile")
            with _profile_runtime_scope(home):
                return act({"act": "standing" if body.get("act") == "standing" else "settle", "again": body.get("again")})

        async def handle(request):
            refused = adapter._check_auth(request)
            if refused is not None:
                return refused
            try:
                body = await request.json()
                profile = body.get("profile") if isinstance(body, dict) else None
                if not isinstance(profile, str) or not PROFILE.match(profile):
                    raise ValueError("profile")
                return web.json_response(await asyncio.get_running_loop().run_in_executor(
                    workers, settled, profile, body))
            except ValueError as error:
                return web.json_response({"detail": str(error)}, status=422)

        app.router.add_post(ROUTE, handle)

    ctx.register_platform_handler("api_server", wire_agent_plugins)
