"""The plugin's own route on the Engine's management listener (#884), mounted at /api/plugins/gtmworks/ behind the
Engine's key: gtmworks says, for the main Agent's profile (?profile=), which session is an Owner's, and takes a person's
marks off again when they stop being an Owner (#886); it reads what the team tools carried out (#1134); and, for any
Agent's profile, that its live command server of a name restarts from its saved entry once no Run of it is in progress
(#1108, servers.py). Nothing here opens a connection out of the Engine."""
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


marks = _beside("marks")
servers = _beside("servers")
acts = _beside("acts")

router = APIRouter()


class Offered(BaseModel):
    provider: str = Field(min_length=1, max_length=64)
    models: Optional[list[str]] = None


class Mark(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    person: str = Field(min_length=1, max_length=200)
    seconds: Optional[int] = None
    # The Company's providers and the models each offers, as gtmworks's screens read them (#1134); a Provider the
    # Administrators switched off is not here. `unread` says the list could not be read, which is not the same as a
    # Company with no Providers.
    access: Optional[list[Offered]] = None
    unread: bool = False


@router.get("/owner-sessions")
def listed():
    return {"sessions": marks.listed()}


@router.post("/owner-sessions")
def mark(body: Mark):
    access = None if body.access is None else [{"provider": one.provider, "models": one.models} for one in body.access]
    until = marks.mark(body.session_id, body.person, body.seconds, access, body.unread)
    return {"ok": True, "session_id": body.session_id, "until": until}


@router.delete("/owner-sessions")
def forget(person: str = Query(min_length=1, max_length=200)):
    return {"ok": True, "person": person, "removed": marks.forget(person)}


# What the team tools carried out, newest first, a session's own when it is named; by `after`, the acts after that one in
# the order they were kept, so a reader that missed a page reads on (#1134).
@router.get("/agent-acts")
def agent_acts(session: Optional[str] = Query(default=None, min_length=1, max_length=200),
               limit: int = Query(default=acts.NEWEST, ge=1, le=500),
               after: Optional[int] = Query(default=None, ge=0)):
    return {"acts": acts.listed(session, limit, after)}


class Restart(BaseModel):
    server: str = Field(pattern=servers.SERVER.pattern)


@router.post("/server-restarts")
def restart(body: Restart):
    return {"ok": True, "server": body.server, "asked": servers.ask(body.server)}
