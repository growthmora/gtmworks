"""An Agent's team chat opened from inside the Engine (#1547), so a Routine the main Agent puts on that Agent can send its
result there. The team chat is the Engine's Bot Chat of the Agent's profile (ADR 0037), and the Engine delivers a job's
result only into a Bot Chat the profile has (cron/scheduler_delivery.py ``_deliver_to_bot_chat``: "no canonical Bot
Chat"). gtmworks keeps none of it.

It makes the same two Engine calls lib/engine/bot-chat.mjs ``openBotChat`` makes when Settings › Recurring tasks turns on
"Send the result to the team chat", on the Engine's own listeners inside its container, with the Engine's own key from
the environment the install gives it (scripts/engine-template.yml, scripts/engine-listener-address.sh):

- the profile marked a Bot with the Agent's name: ``profiles.configure {name, ui_meta: {"hermes-bots": {title}}}`` on the
  management listener's JSON-RPC socket (``/api/ws``, tui_gateway/methods_profiles.py), the Desktop's Bots editor call;
  the Agent's About is already its description, written when it was made, and is left as it is;
- its Bot Chat found by ``profiles.list``'s ``canonical_session``, else made with ``POST /p/<profile>/api/sessions
  {title: "Bot Chat"}`` on the Run API (gateway/platforms/api_server_bot_chat.py ``create_peer_bot_chat``), which a
  second time answers 400 and leaves the one there.

What it leans on is listed in docs/engine-probes/team-routine.md.

A Team chat a person opens is read here too (#4510, dashboard/plugin_api.py GET /bot-chat): `chat_in` finds one profile's Bot
Chat in its own store, by the title that is its identity (methods_profiles.py ``_canonical_session_row``), and `name_in`
the name its marking holds. ``profiles.list`` answers the same after reading every profile the Engine has, which each open
and each read of a chat waited for. A chat this does not answer (none, one archived, one of an internal source) is left to
``profiles.list``, which says what the Engine makes of it.
"""
from __future__ import annotations

import json
import os
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request

TITLE = "Bot Chat"
# One call: the time any other Engine call gets (lib/engine/wire.mjs requestTime), and the create's own 15 s.
CALL_TIME = 15


def chat_in(db, internal=(), *, archived=False):
    """The id of the Bot Chat in a profile's own store, or None when the Engine's roster is to say. `archived`: one archived too,
    which a page comes to by the profile's own list when the roster names none (lib/engine/bot-chat.mjs listedChat)."""
    row = db.titled(TITLE) or {}
    if row.get("archived") and not archived or str(row.get("source") or "").strip().lower() in internal:
        return None
    return str(row.get("id") or "") or None


def name_in(home):
    """The name a profile is marked a Bot with (its profile.yaml, as profiles.configure writes it), or None."""
    import hermes_yaml as yaml
    try:
        kept = yaml.safe_load((pathlib.Path(home) / "profile.yaml").read_text(encoding="utf-8"))
        title = kept["ui_meta"]["hermes-bots"]["title"]
    except (OSError, ValueError, KeyError, TypeError, yaml.YAMLError):
        return None
    return title if isinstance(title, str) else None


def _host(name: str) -> str:
    return os.environ.get(name) or "127.0.0.1"


def _rpc(method: str, params: dict):
    """One JSON-RPC call on the management listener's socket, as lib/engine/bot-chat.mjs makes it: the Engine's
    ``gateway.ready`` event first, then the call and its one answer. None when no answer came."""
    from websockets.sync.client import connect
    key = os.environ.get("HERMES_DASHBOARD_SESSION_TOKEN", "")
    port = os.environ.get("HERMES_DASHBOARD_PORT") or "9119"
    address = f"ws://{_host('HERMES_DASHBOARD_HOST')}:{port}/api/ws?{urllib.parse.urlencode({'token': key})}"
    # One deadline for the whole call, as bot-chat.mjs keeps one timer: a listener that keeps sending other frames ends it.
    until = time.monotonic() + CALL_TIME
    with connect(address, open_timeout=CALL_TIME, close_timeout=2) as socket:
        ready = False
        while True:
            left = until - time.monotonic()
            if left <= 0:
                return None
            frame = json.loads(socket.recv(timeout=left))
            if not ready:
                if frame.get("method") == "event" and (frame.get("params") or {}).get("type") == "gateway.ready":
                    ready = True
                    socket.send(json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}))
                continue
            if frame.get("id") == 1:
                return frame


def _canonical(profile: str):
    answer = _rpc("profiles.list", {})
    rows = ((answer or {}).get("result") or {}).get("profiles")
    row = next((one for one in rows if isinstance(one, dict) and one.get("name") == profile), None) if isinstance(rows, list) else None
    found = ((row or {}).get("canonical_session") or {}).get("id")
    return found if isinstance(found, str) and found else None


def _create(profile: str) -> int:
    """The Run API's create of the profile's Bot Chat: its HTTP status."""
    port = os.environ.get("API_SERVER_PORT") or "8642"
    request = urllib.request.Request(
        f"http://{_host('API_SERVER_HOST')}:{port}/p/{urllib.parse.quote(profile, safe='')}/api/sessions",
        data=json.dumps({"title": TITLE}).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}"})
    try:
        with urllib.request.urlopen(request, timeout=CALL_TIME) as answered:
            return answered.status
    except urllib.error.HTTPError as exc:
        return exc.code


def there(profile: str) -> bool:
    """Whether the profile has its Bot Chat now, asked and nothing changed."""
    try:
        return bool(_canonical(profile))
    except Exception:  # noqa: BLE001 - an Engine that could not answer: the caller opens it, which says whether it is there
        return False


def open_chat(profile: str, name: str) -> bool:
    """Whether the profile has its Bot Chat now: marked a Bot with the Agent's name, then found or made. Any answer but
    the chat there is False, and the caller keeps the result with the task."""
    try:
        marked = _rpc("profiles.configure", {"name": profile, "ui_meta": {"hermes-bots": {"title": name}}})
        if not marked or (marked.get("result") or {}).get("ok") is not True:
            return False
        if _canonical(profile):
            return True
        status = _create(profile)
        # 201 made it; 400 is a chat of that title made meanwhile, which the Engine then names as the canonical one.
        return status == 201 or (status == 400 and bool(_canonical(profile)))
    except Exception:  # noqa: BLE001 - an Engine that could not answer leaves the result with the task
        return False
