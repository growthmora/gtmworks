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

What the tool may start is gtmworks's, not its own: an App already on the Agent's Apps screen — one gtmworks wrote with
its way back — since a catalogue App the tool installs itself sends the person's browser to the Engine's loopback (C8),
and a hosted connector needs a Nous account (C3, C10). The plugin's prompt section says so (``__init__.py`` ``RULE``),
and ``__init__.py``'s ``pre_tool_call`` hook refuses the tool in a session an Administrator did not ask in, with the words
the Apps screen uses.
"""
from __future__ import annotations

import time
import urllib.error
import urllib.parse
import urllib.request

NAME = "gtmworks"
TOOL = "manage_connections"
# The actions that start something in an account; `status` reads and `display` only shows the list in Hermes's own app.
STARTING = ("connect", "reconnect", "install", "enable", "authorize", "rename")
# The words the Apps screen's own refusal uses (lib/messages/apps.en.json, error.appsNotAllowed), said in full.
NOT_OWNER = ("Only an Administrator of this Company can connect an App. Ask an Administrator to connect it on the Apps "
             "screen.")
# How long a kept receiver is used: the Engine's own flow gives the person 300 s, so an entry older than this is one a
# later process may hold, and is never tried.
KEPT_SECONDS = 3600


def starting(args: dict | None) -> bool:
    """Whether this call of the tool starts a sign-in or an install, rather than reading what is connected."""
    return str((args or {}).get("action") or "status").strip().lower() in STARTING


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
