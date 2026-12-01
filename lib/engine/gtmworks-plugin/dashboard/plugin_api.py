"""The plugin's own route on the Engine's management listener (#884), mounted at /api/plugins/gtmworks/ behind the
Engine's key: gtmworks says, for the main Agent's profile (?profile=), which session is an Owner's, and takes a person's
marks off again when they stop being an Owner (#886); for any Agent's profile, that its live command server of a name
restarts from its saved entry once no Run of it is in progress (#1108, servers.py); and a person's answer to a sign-in
Hermes's own connections tool started (#1133, connections.py), which the Engine's own callback route does not know.
Nothing here opens a connection out of the Engine."""
from __future__ import annotations

import importlib.util
import pathlib
from typing import Optional

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

# The dashboard imports this file on its own; the plugin's modules sit beside its __init__.py.
def _beside(name: str):
    spec = importlib.util.spec_from_file_location(f"gtmworks_plugin_{name}", pathlib.Path(__file__).resolve().parent.parent / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


connections = _beside("connections")
marks = _beside("marks")
servers = _beside("servers")

router = APIRouter()


class Mark(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    person: str = Field(min_length=1, max_length=200)
    seconds: Optional[int] = None
    # The tools this mark lets the session use (#1133): `make`, `connections`, or none for both (an earlier release's).
    tools: Optional[list[str]] = None


@router.get("/owner-sessions")
def listed():
    return {"sessions": marks.listed()}


@router.post("/owner-sessions")
def mark(body: Mark):
    until = marks.mark(body.session_id, body.person, body.seconds, body.tools)
    return {"ok": True, "session_id": body.session_id, "until": until}


@router.delete("/owner-sessions")
def forget(person: str = Query(min_length=1, max_length=200)):
    return {"ok": True, "person": person, "removed": marks.forget(person)}


class Restart(BaseModel):
    server: str = Field(pattern=servers.SERVER.pattern)


@router.post("/server-restarts")
def restart(body: Restart):
    return {"ok": True, "server": body.server, "asked": servers.ask(body.server)}


@router.get("/oauth-relay/{server}")
def oauth_relay(server: str, code: Optional[str] = None, state: Optional[str] = None,
                error: Optional[str] = None, iss: Optional[str] = None):
    """A person's answer to a sign-in Hermes's connections tool started (#1133): the flow waits in the gateway's own
    process, on a loopback receiver of its own, which the Engine's callback route does not know and cannot reach from the
    dashboard's process. The port the plugin kept after the tool ran is the way in; the receiver checks the state itself.
    Answers whether a flow was found and what the receiver said, never the flow, its state or the person's code."""
    return connections.relay(server, {"code": code, "state": state, "error": error, "iss": iss})
