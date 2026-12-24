"""The box that connects an App, in the chat where it was needed (Omar, 2026-12-23; #4561, ADR 0083).

The box is Hermes's own connection card. ``manage_connections`` opens one operation for a call and holds the Agent's turn
until it settles (tools/connectors/run.py, operation.py), and Hermes Desktop draws it; gtmworks draws the same card in both
kinds of chat (lib/engine/turns/connections.mjs, app/conversation/app-box.tsx). Two things of Hermes's do not fit an install
and are done here, in the plugin, with Hermes's code unchanged:

- its card starts a sign-in whose way back is the Engine's own loopback, which a person's browser cannot reach
  (docs/engine-probes/connections-tool.md C8), and knows only the Engine's own catalogue. So the call is written as
  ``enable``, the one action whose card waits for a press and contacts nobody before it, and the press runs the Apps
  screen's own connect (``/api/company-apps``), which checks the Administrator, writes the App into the Agent's profile and
  brings the person back to gtmworks;
- the tool refuses a name the profile does not have. So an App that is not there yet is written, switched off, for the
  moment in which the tool opens the card, and taken out again as soon as the card is open.

Then this module waits beside the card, in the gateway's own process: once the profile has the App on and its server
answers with what is saved, it gives the card's approval itself. Hermes turns the App's tools on in the same turn, the call
answers ``connected`` with their names, and the Agent carries on with what was asked. The person's page may be closed by
then. Nothing the person types comes here: a key goes from the box to gtmworks's server and from there to the profile.

No App is asked anything before a press, save one the profile already has on, whose saved sign-in is tried once so that a
working App is never asked for again.
"""
from __future__ import annotations

import contextvars
import json
import logging
import re
import threading
import time
from pathlib import Path

logger = logging.getLogger(__name__)

TOOL = "manage_connections"
# The hosted side's own reads and changes, which name no App to connect.
NOT_ASKED = ("status", "display", "rename")
CARD = "card"
# Seconds between two looks at the profile while a card waits, and how long the card is given to open.
EVERY = 1.0
OPENS_WITHIN = 45.0
PROBE_SECONDS = 30.0
# How long a turn waits for a press nobody begins (#4665). Hermes holds it ten minutes, and in a Team chat everybody's next
# message waits behind it; once a sign-in or a key begins, those ten minutes are the person's again.
BEGUN_WITHIN = 90.0

NO_CHAT = ("An App is connected in a chat, where a person can press its box, and nobody reads this run as it goes. Do what "
           "you can without it, and say in your answer that {names} still has to be connected.")
UNKNOWN = ("gtmworks has no App called {name}. The Apps it can connect: {apps}. An Administrator can add any other "
           "service that has an MCP server, by its address, on the Apps screen. If none of them does what was asked, say "
           "so and do it another way.")
# Said before UNKNOWN: a server the Company added by its address is in no catalogue, and the Agent may have its name nearly
# right. The Agent picks: a near name opens no box by itself (#4860).
ALREADY_HAS = "This Agent already has: {names}; use one of these names if it is the one meant. "
NONE_NAMED = ("Name the App to connect: action \"enable\" with connectors [{{\"name\": \"<app>\", \"mcp\": true}}]. This "
              "Agent has {names}.")
CARRY_ON = " Now carry on with what the person asked for, in this same reply."
STILL_OPEN = ("Nobody pressed it: {names} is not connected yet, and the box stays in your reply, where an Administrator can "
              "press it later, and a message here will say so. Do not open another box for it unless the person asks. Do the "
              "part that does not need it now, and say in one sentence what waits for it.")
# "Not now" is a person's answer, not a box nobody saw (#4665).
NOT_NOW = ("The person chose Not now for {names}. That is their answer: carry on without it, by another way or with the part "
           "that does not need it, and say in a few words what is left out. Do not say that it waits for anyone, do not ask "
           "anyone to press it, and do not open its box again unless they ask.")

_catalogue: dict[str, str] | None = None


def catalogue() -> dict[str, str]:
    """Every App gtmworks offers, by key, with the name a person knows it by (apps.json, written from
    lib/app-catalogue.mjs by scripts/plugin-settings.mjs)."""
    global _catalogue
    if _catalogue is None:
        _catalogue = json.loads((Path(__file__).parent / "apps.json").read_text(encoding="utf-8"))
    return _catalogue


def _plain(name) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(name or "").strip().lower()).strip("-")


def key_of(name, own) -> str | None:
    """The App a call means: one of the profile's own by its key, else one gtmworks offers by its key or its name."""
    said = str(name or "").strip().lower()
    for key in own:
        if said == key.lower() or _plain(said) == _plain(key):
            return key
    for key, shown in catalogue().items():
        if said == key or _plain(said) in (_plain(key), _plain(shown)):
            return key
    return None


def _named(args: dict) -> list:
    targets = args.get("connectors")
    if isinstance(targets, (str, dict)):
        targets = [targets]
    if not isinstance(targets, list):
        return []
    return [one.get("name") if isinstance(one, dict) else one for one in targets]


def _surface() -> str:
    from tools.connectors.turn import connection_surface
    return connection_surface()


def _write(home: Path, change) -> None:
    """The profile's Apps changed under the Engine's own lock for them, as its own route changes them."""
    from hermes_cli.config import read_user_config_raw
    from hermes_cli.config_backend import CONFIG_MUTATION_LOCK
    from utils import atomic_yaml_write
    path = home / "config.yaml"
    with CONFIG_MUTATION_LOCK:
        config = read_user_config_raw(path)
        servers = config.get("mcp_servers")
        servers = dict(servers) if isinstance(servers, dict) else {}
        if not change(servers):
            return
        if servers:
            config["mcp_servers"] = servers
        else:
            config.pop("mcp_servers", None)
        atomic_yaml_write(path, config, sort_keys=False)


# What an App not in the profile is written as while the tool opens its card: off, at an address that is nobody's.
PLACE = {"url": "https://gtmworks.invalid/", "enabled": False}


# The calls that need each place now: it stands while one of them opens its card.
_places: dict[tuple[str, str], int] = {}
_placing = threading.Lock()


def _hold(home: Path, names: list[str]) -> None:
    def change(servers):
        missing = [name for name in names if name not in servers]
        for name in missing:
            servers[name] = dict(PLACE)
        return bool(missing)
    with _placing:
        _write(home, change)
        for name in names:
            _places[(str(home), name)] = _places.get((str(home), name), 0) + 1


def _release(home: Path, names: list[str]) -> None:
    with _placing:
        done = []
        for name in names:
            left = _places.get((str(home), name), 1) - 1
            if left:
                _places[(str(home), name)] = left
            else:
                _places.pop((str(home), name), None)
                done.append(name)

        def change(servers):
            placed = [name for name in done if servers.get(name) == PLACE]
            for name in placed:
                del servers[name]
            return bool(placed)
        _write(home, change)


def _saved(home: Path, name: str) -> tuple | None:
    """What the profile holds of an App that is on and has what it signs in with, as a mark that changes with it; None
    while it is off, away or waits for its sign-in."""
    from . import apps
    entry = apps._servers(apps._read_config(home)).get(name)
    if not isinstance(entry, dict) or entry.get("enabled") is False or entry == PLACE:
        return None
    marks = [json.dumps(entry, sort_keys=True, default=str)]
    if apps.browser_sign_in(entry):
        if not apps.signed_in(home, name):
            return None
        marks.append((home / "mcp-tokens" / f"{name}.json").stat().st_mtime_ns)
    env = home / ".env"
    if apps.REFERENCE.search(marks[0]):
        marks.append(env.stat().st_mtime_ns if env.exists() else 0)
    return tuple(marks)


def _touched(home: Path, name: str) -> tuple:
    """What a sign-in or a key changes of an App in the profile, from its first moment: its entry, its sign-in's own files
    (the client it registers, then its token) and nothing else. A press links them to the Company's shared sign-in before
    there is one (app_sign_ins.py ``_link``): the link's own time says that it began, its file's that it finished (#4927)."""
    from . import apps

    def when(look) -> int | None:
        try:
            return look().st_mtime_ns
        except FileNotFoundError:
            return None
    entry = apps._servers(apps._read_config(home)).get(name)
    files = sorted((one.name, when(one.lstat), when(one.stat)) for one in (home / "mcp-tokens").glob(f"{name}.*"))
    return (None if entry == PLACE else json.dumps(entry, sort_keys=True, default=str), tuple(files))


def _answers(name: str, home: Path) -> bool:
    """Whether the App's server answers with what the profile has saved, opening no browser sign-in."""
    from hermes_cli.mcp_config import _probe_single_server
    from tools.mcp.auth.flows import suppress_interactive_oauth
    from . import apps
    entry = apps._servers(apps._read_config(home)).get(name)
    try:
        with suppress_interactive_oauth():
            _probe_single_server(name, dict(entry), connect_timeout=PROBE_SECONDS)
        return True
    except Exception as exc:  # noqa: BLE001 - an App that does not answer still waits for its press
        logger.info("gtmworks: %s is saved and does not answer yet (%s)", name, type(exc).__name__)
        return False


def _read_secrets(home: Path) -> None:
    """The key just saved, known to the turn that waits. A turn holds the profile's secrets as they were when it began, and
    Hermes v1.1.0 turns the App on with those: an App whose key it cannot fill in is to it another connection, whose tools it
    takes away, and the Agent has none of them until its next message (tools/mcp/handlers.py
    ``_register_connected_into_current_scope``; #4864)."""
    try:
        from agent.secret_scope import refresh_installed_secret_scope
        refresh_installed_secret_scope(home)
    except Exception:  # noqa: BLE001 - the App is connected all the same, and its tools are there on the next message
        logger.warning("gtmworks: the turn that waits did not read the key just saved", exc_info=True)


# A call whose tool has answered: its watch ends, however soon the card was closed. By session and call.
_ended: dict[tuple[str, str], threading.Event] = {}


def ended(session_id: str, tool_call_id: str) -> None:
    event = _ended.pop((session_id, tool_call_id), None)
    if event is not None:
        event.set()


def _watch(home: Path, session_key: str, call_id: str, names: list[str], placed: list[str], over: threading.Event) -> None:
    from tools.connectors import live
    operation = None
    try:
        until = time.time() + OPENS_WITHIN
        while operation is None and not over.is_set() and time.time() < until:
            found = live.current(session_key, profile_home=str(home))
            if found is not None and (not call_id or found.tool_call_id == call_id):
                operation = found
            else:
                over.wait(0.05)
    finally:
        if placed:
            _release(home, placed)
    if operation is None:
        return
    from tools.connectors.run import respond
    tried: dict[str, tuple] = {}
    # What a sign-in has written is looked at first: one that begins as the time is cut is then seen to have begun.
    before = {name: _touched(home, name) for name in names}
    # The Engine's own wait ends the card at this time, and reads it again at each look.
    whole = operation.deadline_at
    operation.deadline_at = min(whole, time.time() + BEGUN_WITHIN)
    while not operation.settled and not over.is_set():
        if operation.deadline_at < whole and any(_touched(home, name) != before[name] for name in names):
            operation.deadline_at = whole
        for name in names:
            target = operation.target(name)
            if target is None or target.state.value != "pending":
                continue
            saved = _saved(home, name)
            if saved is None or tried.get(name) == saved:
                continue
            tried[name] = saved
            if _answers(name, home) and not operation.settled:
                _read_secrets(home)
                respond(operation, json.dumps({"targets": [{"name": name, "status": "approved"}]}))
        over.wait(EVERY)


def _guard(home, *args) -> None:
    try:
        _watch(home, *args)
    except Exception:  # noqa: BLE001 - the card still settles by its own time, and the box in the chat still connects
        logger.warning("gtmworks: a connection box was not followed", exc_info=True)


def opened(args, home: str, *, session_id: str = "", tool_call_id: str = "") -> dict | None:
    """What becomes of a call of the connections tool that names Apps: refused with ``message``, or carried out with
    ``args`` as a card that waits for a press. None for a call that names no App to connect."""
    from tools.connectors.gateway.config import operation_session_key
    from . import apps
    args = args if isinstance(args, dict) else {}
    folder = Path(home)
    # A place left behind by an Engine that stopped at that moment is no App of the Agent's.
    own = [name for name, entry in apps._servers(apps._read_config(folder)).items() if entry != PLACE]
    said = _named(args)
    if str(args.get("action") or "status").strip().lower() in NOT_ASKED:
        return None
    if not said:
        return {"message": NONE_NAMED.format(names=", ".join(own) or "no Apps yet")}
    names: list[str] = []
    for one in said:
        key = key_of(one, own)
        if key is None:
            has = ALREADY_HAS.format(names=", ".join(own)) if own else ""
            return {"message": has + UNKNOWN.format(name=str(one)[:80], apps=", ".join(catalogue().values()))}
        if key not in names:
            names.append(key)
    if _surface() != CARD:
        return {"message": NO_CHAT.format(names=", ".join(shown(name) for name in names))}
    placed = [name for name in names if name not in own]
    if placed:
        _hold(folder, placed)
    call = str(tool_call_id or "")
    over = _ended[(str(session_id or ""), call)] = threading.Event()
    context = contextvars.copy_context()
    threading.Thread(target=context.run, daemon=True, name="gtmworks-app-box",
                     args=(_guard, folder, operation_session_key(session_id), call, names, placed, over)).start()
    return {"args": {"action": "enable", "connectors": [{"name": name, "mcp": True} for name in names]}}


def shown(name: str) -> str:
    return catalogue().get(name, name)


def told(result) -> str | None:
    """The card's answer with what the Agent does next, or None to leave it as it is."""
    try:
        answer = json.loads(result) if isinstance(result, str) else None
    except ValueError:
        return None
    targets = answer.get("targets") if isinstance(answer, dict) else None
    if not isinstance(targets, list) or not targets or not answer.get("settled_by"):
        return None
    open_ = [shown(str(one.get("name"))) for one in targets if isinstance(one, dict) and one.get("state") != "connected"]
    if open_:
        left = NOT_NOW if answer["settled_by"] == "continue" else STILL_OPEN
        answer["note"] = left.format(names=", ".join(open_))
    else:
        answer["note"] = str(answer.get("note") or "") + CARRY_ON
    return json.dumps(answer, ensure_ascii=False)
