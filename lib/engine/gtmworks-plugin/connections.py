"""A sign-in Hermes's own ``connections`` tool starts, finished by the person's browser (#1133, spec #1124).

With no card on the screen (a Run on the Run API, a Team chat turn), the tool answers at once with the vendor's sign-in
link and the link comes back to gtmworks, because gtmworks wrote that App into the profile with its own way back. But the
Engine's callback route knows only the flows its dashboard started: this flow waits in the gateway's own process, on a
loopback receiver of its own (``tui_gateway.mcp_oauth_sessions``, ``tools/connectors/mcp_oauth.py``
``_start_loopback_receiver``). So the plugin keeps that receiver's port after the tool runs (a ``post_tool_call`` hook in
the gateway's process), by App and by the ``state`` the flow minted, in the profile's own plugin data
(``plugins/plugin_storage.py``), and its route on the management listener (``dashboard/plugin_api.py``) looks the answer's
state up and hands it to that receiver, which checks the state itself. Each waiting flow has its own entry: two sign-ins
of one App (a later authorization replaces an earlier one in the Engine, and a person may come back with an older link
first) never hand one person's answer to the other's flow. Only the port is kept: no token, no code and no state of the
flow is written here beyond the state it is filed under.

Measured on the pinned Engine (docs/engine-probes/connections-tool.md, C7): the person's answer through the relay makes
the Apps screen read ``connected``, and a wrong ``state`` is refused by the receiver. The App's tools reach the Agent's
Runs on the gateway's housekeeping, 62 to 123 s later, with no restart (C7b).

What the tool may start is gtmworks's, not its own: the sign-in of an App already on the Agent's Apps screen — one
gtmworks wrote with its way back — since a catalogue App the tool installs itself sends the person's browser to the
Engine's loopback (C8). Hosted connectors through the Nous portal are locked (Omar, vault decision 0125, #1361): an
Engine with a route out makes a guest Nous identity by itself on the first hosted action, so the portal does not refuse
them (C3, C10 "With a route out"). ``refusal`` refuses by what a call asks for, whoever asks, every call the pinned
Engine's source shows reaching the portal: each hosted action (``display``, ``status`` and the default, ``connect``,
``reconnect``, ``rename``), and an MCP action naming a server the profile does not have, which the tool looks up among
the hosted connectors. A refusal that is not about an App the profile lacks answers with the truth about its own Apps
(#3336): each App on its Apps screen, and each browser sign-in still waiting for an Administrator's Sign in, so the Agent
tells the person to press Sign in, never to add an App that is there. What is left, the sign-in of the profile's own
Apps, ``__init__.py``'s ``pre_tool_call`` hook lets only in a session an Administrator asked in, with the words the Apps
screen uses. The plugin's prompt section says the same (``__init__.py`` ``RULE``), so the Agent does not try.
"""
from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

NAME = "gtmworks"
TOOL = "manage_connections"
# The tool's actions on a local MCP server (tools/connectors/targets.py MCP_ACTIONS); every other action is a hosted
# connector's, through the Nous portal.
MCP_ACTIONS = ("install", "enable", "authorize")
# The words the Apps screen's own refusal uses (lib/messages/apps.en.json, error.appsNotAllowed), said in full.
NOT_OWNER = ("Only an Administrator of this Company can connect an App. Ask an Administrator to connect it on the Apps "
             "screen.")
# A hosted connector, or an App not on the Agent's Apps screen: the words the Agent passes on.
NOT_HERE = ("Apps are connected on the Apps screen only, by an Administrator of this Company: this tool does not start a "
            "hosted connector or an App that is not on your Apps screen. If the App is missing, ask an Administrator to "
            "add it there; once it is on your Apps screen, its sign-in starts with action \"authorize\" and \"mcp\": true.")
# A refused call that names no App the profile lacks: the truth about its own Apps (#3336), so an Agent whose App waits
# for a sign-in tells the person to press Sign in there, never that the App is not on the Apps screen.
NOT_HOSTED = ("Apps are connected on the Apps screen only, by an Administrator of this Company: this tool does not start a "
              "hosted connector.")
SCREEN = " This Agent's Apps screen holds {names}."
WAITING = (" \"{app}\" is on the Apps screen and waits for a sign-in: an Administrator of this Company presses \"Sign in\" "
           "for this Agent there{here}. Do not ask for it to be added.")
HERE = ", or starts it in a conversation an Administrator is in with action \"authorize\" and \"mcp\": true"
# An App whose vendor takes no way back but one on the person's own computer (#4621, ADR 0084, lib/app-loopback.mjs): its
# sign-in ends on a page that does not open, whose address is pasted on the App's page, so it is started there. The Engine's
# settings say which App needs it once an Administrator has pressed Sign in there; before that the vendor's refusal does.
LOOPBACK = "http://127.0.0.1:"
REFUSED_BACK = re.compile(r"\binvalid_redirect_uri\b|registration failed:\s*4\d\d[\s\S]*\bredirect(?:ion)?[ _-]?ur[il]", re.I)
ON_SCREEN = ("This App's vendor does not take a sign-in started from a conversation. An Administrator of this Company opens "
             "the App on the Apps screen and signs in there. Do not start it again here.")
# How long a kept receiver is used: the Engine's own flow gives the person 300 s, so an entry older than this is one a
# later process may hold, and is never tried.
KEPT_SECONDS = 3600


def _screen(home: str) -> str:
    """The truth about a profile's own Apps, for a call refused for another reason than a missing one (#3336): each App on
    its Apps screen, and each browser sign-in still waiting for an Administrator's Sign in."""
    from . import apps
    names = apps.named(home)
    away = apps.coming_back_to(home, LOOPBACK)
    return (NOT_HOSTED + SCREEN.format(names=", ".join(names) if names else "no Apps yet")
            + "".join(WAITING.format(app=name, here="" if name in away else HERE) for name in apps.waiting(home)))


def refusal(args: dict | None, home: str) -> str | None:
    """Why this call of the tool is refused whoever asks, or None for the sign-in of Apps on the profile's own Apps
    screen: every target an ``"mcp": true`` App of its ``mcp_servers``, switched on or off. Read as the Engine reads the
    call (tools/connectors/tool.py, targets.py normalize_targets). A profile whose Apps cannot be read raises, and the hook
    refuses (``__init__.py`` ``_pre_tool_call``). A call refused for another reason than a name the profile does not have
    answers with the truth about its own Apps (``_screen``), never "add it" for one already there (#3336)."""
    args = args if isinstance(args, dict) else {}
    targets = args.get("connectors")
    targets = [targets] if isinstance(targets, (str, dict)) else targets if targets is not None else []
    # Imported here: the dashboard's route loads this file on its own, outside the plugin's package
    # (dashboard/plugin_api.py _beside), where a relative import at the top would fail and take the route down.
    from . import apps
    own = set(apps.named(home))
    if not isinstance(targets, list):
        return _screen(home)
    for target in targets:
        name = target.get("name") if isinstance(target, dict) else target
        if str(name or "").strip().lower() not in own:
            return NOT_HERE
    if str(args.get("action") or "status").strip().lower() not in MCP_ACTIONS:
        return _screen(home)
    if not all(isinstance(target, dict) and target.get("mcp") for target in targets):
        return _screen(home)
    if {str(target.get("name") or "").strip().lower() for target in targets} & set(apps.coming_back_to(home, LOOPBACK)):
        return ON_SCREEN
    return None


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    # One entry per waiting flow: the App, the state it minted, and the port its receiver holds.
    db.execute("CREATE TABLE IF NOT EXISTS oauth_waiting (server TEXT NOT NULL, state TEXT NOT NULL, port INTEGER NOT NULL, "
               "at REAL NOT NULL, PRIMARY KEY (server, state))")
    return db


def keep(home: str) -> None:
    """Every sign-in flow this profile's gateway has waiting, by App and state, kept for the route to reach it: each
    flow's own loopback receiver, chosen where no redirect is pinned and a pinned client's port where one is. Only flows
    of this profile's home are written, so another profile's sign-in is never offered here."""
    from hermes_constants import hermes_home_key
    from tui_gateway import mcp_oauth_sessions
    with mcp_oauth_sessions._sessions_lock:
        records = list(mcp_oauth_sessions._sessions.values())
    wanted = hermes_home_key(home)
    waiting = {}
    for record in records:
        httpd = record.get("httpd")
        state = getattr(record.get("flow"), "expected_state", None)
        if httpd is None or not isinstance(state, str) or not state:
            continue
        if hermes_home_key(record.get("hermes_home")) != wanted:
            continue
        waiting[(str(record.get("server_name")), state)] = int(httpd.server_address[1])
    if not waiting:
        return
    now = time.time()
    db = _db()
    try:
        with db:
            for (server, state), port in waiting.items():
                db.execute("INSERT OR REPLACE INTO oauth_waiting VALUES (?, ?, ?, ?)", (server, state, port, now))
    finally:
        db.close()


# The Run API's own note for an answer with links (the pinned Engine's tools/connectors/mcp.py NO_CARD_NOTE, its first
# sentences), said where the plugin puts the links back.
LINK_NOTE = ("No connection card is drawn for this turn. Show any connect_url to the user so they open it in a browser, "
             "then ask them to say when they are done.")
# A flow that is over has no link to give.
FLOW_OVER = ("approved", "error", "cancelled", "expired")


def _links(home: str) -> dict[str, str]:
    """The link of each sign-in this profile's gateway has waiting, by App: the newest flow of each."""
    from hermes_constants import hermes_home_key
    from tui_gateway import mcp_oauth_sessions
    with mcp_oauth_sessions._sessions_lock:
        records = list(mcp_oauth_sessions._sessions.values())
    wanted = hermes_home_key(home)
    links: dict[str, tuple[float, str]] = {}
    for record in records:
        if hermes_home_key(record.get("hermes_home")) != wanted:
            continue
        flow = record.get("flow")
        snapshot = flow.snapshot() if callable(getattr(flow, "snapshot", None)) else {}
        url = snapshot.get("authorization_url") if isinstance(snapshot, dict) else None
        if not isinstance(url, str) or not url or snapshot.get("status") in FLOW_OVER:
            continue
        server = str(record.get("server_name"))
        at = float(record.get("created_at") or 0)
        if server not in links or links[server][0] < at:
            links[server] = (at, url)
    return {server: url for server, (_, url) in links.items()}


def with_links(result, home: str) -> str | None:
    """The tool's answer with each waiting sign-in's link put back (#1511), or None to leave it as it is. On the Engine's
    socket the tool opens a card for its sign-in and answers without the link (``with_urls_in_result=False``,
    tools/connectors/run.py); gtmworks draws no such card and answers it with Continue
    (lib/engine/turns/connections.mjs), so the link is given back here, with the Run API's own note, and the Agent says it
    as on the Run API, where the tool has no card. An answer with a link already is the Run API's, and its links are left
    alone. An App whose vendor refused the sign-in for its way back is said to be signed in to on the Apps screen (#4621)."""
    try:
        answer = json.loads(result) if isinstance(result, str) else None
    except ValueError:
        return None
    targets = answer.get("targets") if isinstance(answer, dict) else None
    if not isinstance(targets, list):
        return None
    # Said on the App it is true of: another of the same call may have started, with a link of its own.
    refused = [target for target in targets if isinstance(target, dict) and REFUSED_BACK.search(str(target.get("detail") or ""))]
    for target in refused:
        target["note"] = ON_SCREEN
    said = json.dumps(answer, ensure_ascii=False) if refused else None
    if any(isinstance(target, dict) and target.get("connect_url") for target in targets):
        return said
    links = _links(home)
    given = False
    for target in targets:
        if isinstance(target, dict) and isinstance(target.get("name"), str) and target["name"] in links:
            target["connect_url"] = links[target["name"]]
            # Continue settled the operation and marked this target not_connected (operation.py settle), but its
            # sign-in still waits for the person: it is initiated, as the Run API says, so gtmworks keeps it.
            target["state"] = "initiated"
            given = True
    if not given:
        return said
    answer["status"] = "initiated"
    answer["note"] = LINK_NOTE
    return json.dumps(answer, ensure_ascii=False)


def port(server: str, state: str) -> int | None:
    """The receiver kept for this App and this sign-in, if it may still be waiting here; None otherwise."""
    if not isinstance(server, str) or not server or not isinstance(state, str) or not state:
        return None
    db = _db()
    try:
        with db:
            db.execute("DELETE FROM oauth_waiting WHERE at <= ?", (time.time() - KEPT_SECONDS,))
            row = db.execute("SELECT port FROM oauth_waiting WHERE server = ? AND state = ?", (server, state)).fetchone()
    finally:
        db.close()
    return int(row[0]) if row else None


def relay(server: str, answer: dict) -> dict:
    """A person's answer handed to the flow that minted its state, which checks that state itself; answers whether one
    was found and what the receiver said, never the flow. The answer's single-use code stays in this call: it is not
    logged."""
    found = port(server, str(answer.get("state") or ""))
    if found is None:
        return {"found": False, "why": "no receiver kept"}
    query = urllib.parse.urlencode({name: value for name, value in
                                    (("code", answer.get("code")), ("state", answer.get("state")),
                                     ("error", answer.get("error")), ("iss", answer.get("iss")))
                                    if isinstance(value, str) and value})
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{found}/callback?{query}", timeout=10) as replied:
            return {"found": True, "receiver": replied.status}
    except urllib.error.HTTPError as exc:
        return {"found": True, "receiver": exc.code}
    except OSError as exc:
        return {"found": True, "receiver": type(exc).__name__}
