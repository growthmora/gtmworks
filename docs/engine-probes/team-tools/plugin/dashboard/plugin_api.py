"""The probes' route on the Engine's management listener (#1129), at /api/plugins/gtmprobe/ behind the Engine's key. Not
part of the product.

``GET /oauth-callback/<server>?code&state`` hands a person's answer to a sign-in that Hermes's own ``connections`` tool
started, from inside the Engine: it finds the flow among the ones the tool registered (``tui_gateway.mcp_oauth_sessions``)
by its App and its exact ``state``, and gives it the answer with the flow's own ``deliver_callback``, which is what the
flow's loopback receiver does. The Engine's own callback route (``/api/mcp/oauth/callback/<server>``) looks only at the
flows its dashboard started, so it does not find this one. It answers ``found``/``delivered`` only, never the flow.

The management listener is a process of its own beside the gateway that runs a Run's tools, so the first way finds no
flow there. ``GET /oauth-relay/<server>?profile&code&state`` is the second way: it reads the loopback port the plugin's
hook kept for that App in the profile's plugin data and hands the answer to the flow's own receiver over the container's
loopback, which checks the state itself.
"""
from __future__ import annotations

import secrets
from typing import Optional

from fastapi import APIRouter

router = APIRouter()


@router.get("/oauth-callback/{server}")
def oauth_callback(server: str, code: Optional[str] = None, state: Optional[str] = None,
                   error: Optional[str] = None, iss: Optional[str] = None):
    from tui_gateway import mcp_oauth_sessions
    with mcp_oauth_sessions._sessions_lock:
        records = list(mcp_oauth_sessions._sessions.values())
    flows = [one["flow"] for one in records if one.get("server_name") == server]
    flow = next((one for one in flows if one.expected_state is not None and state is not None
                 and secrets.compare_digest(one.expected_state, state)), None)
    if flow is None:
        return {"found": False, "flows_for_server": len(flows), "flows": len(records)}
    try:
        flow.deliver_callback(code=code, state=state, error=error, iss=iss)
    except ValueError as exc:
        return {"found": True, "delivered": False, "error": str(exc)}
    return {"found": True, "delivered": True}


@router.get("/oauth-relay/{server}")
def oauth_relay(server: str, profile: str, code: Optional[str] = None, state: Optional[str] = None,
                error: Optional[str] = None, iss: Optional[str] = None):
    import json
    import pathlib
    import urllib.error
    import urllib.parse
    import urllib.request
    from hermes_constants import get_hermes_home
    home = pathlib.Path(str(get_hermes_home()))
    root = home if home.name == profile else home / "profiles" / profile
    try:
        ports = json.loads((root / "plugin-data" / "gtmprobe" / "receivers.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"found": False, "why": "no receiver kept"}
    port = ports.get(server)
    if not isinstance(port, int):
        return {"found": False, "why": "no receiver for this App"}
    query = urllib.parse.urlencode({k: v for k, v in (("code", code), ("state", state), ("error", error), ("iss", iss)) if v})
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/callback?{query}", timeout=10) as answer:
            return {"found": True, "receiver": answer.status}
    except urllib.error.HTTPError as exc:
        return {"found": True, "receiver": exc.code}
    except OSError as exc:
        return {"found": True, "receiver": type(exc).__name__}
