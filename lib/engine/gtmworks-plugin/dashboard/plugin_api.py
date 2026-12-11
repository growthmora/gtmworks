"""The plugin's own route on the Engine's management listener (#884), mounted at /api/plugins/gtmworks/ behind the
Engine's key: gtmworks says, for the main Agent's profile (?profile=), which session is an Owner's, and takes a person's
marks off again when they stop being an Owner (#886); it reads what the team tools carried out (#1134); for any Agent's
profile, that its MCP servers reload from their saved entries, a server added, removed or changed included, once no Run
of it is in progress (#2253, #1108, servers.py); a Card's Business line changed by a person, with the comment that counts
it (#1156, lines.py), and a removed line's own Skill deleted from the Company's shared space (#1160, lines.py); and a
person's answer to a sign-in Hermes's own connections tool started (#1133, connections.py), which the
Engine's own callback route does not know; and, for one profile, its hub Skills with whether each has an update, and the
update of one of them (#1259, hub.py), which the Engine's own hub routes do not offer; and, for one profile, a file
uploaded, a folder made and a file or an empty folder deleted in its own folder of the Company's work folder, in the work
sandbox through the profile's ssh workspace (#1263, library.py), which the Engine mounts read-only; and, for any Agent's
profile, the grant of the Run a Member started by mentioning it on a Plan card, given and taken back (#1384, plan.py); an
Agent's profile given a new name to show, its id kept (#1569, names.py), which the Engine's management listener cannot
write for a named profile; and a refresh of the stored system prompt of every Agent profile's open sessions, so a Company
knowledge edit reaches them on their next turn (#1923, prompts.py); and many of the Engine's own read routes answered in
one call, so a Settings part reads every Agent's profile with one request instead of one per profile and route (#2478,
profile_reads.py), with the key and address of a provider that lists its own models among them (#2499). Only the hub check
reaches out of the Engine, to the hub's own sources, as the Engine's own hub routes do."""
from __future__ import annotations

import importlib.util
import json
import pathlib
from typing import Optional
from urllib.parse import parse_qs, urlsplit

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

# The dashboard imports this file on its own; the plugin's modules sit beside its __init__.py.
def _beside(name: str):
    spec = importlib.util.spec_from_file_location(f"gtmworks_plugin_{name}", pathlib.Path(__file__).resolve().parent.parent / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


connections = _beside("connections")
marks = _beside("marks")
servers = _beside("servers")
acts = _beside("acts")
lines = _beside("lines")
hub = _beside("hub")
library = _beside("library")
plan = _beside("plan")
prompts = _beside("prompts")
names = _beside("names")
profile_reads = _beside("profile_reads")

router = APIRouter()


class Offered(BaseModel):
    provider: str = Field(min_length=1, max_length=64)
    models: Optional[list[str]] = None


class Mark(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    person: str = Field(min_length=1, max_length=200)
    seconds: Optional[int] = None
    # The tools this mark lets the session use (#1133): `make`, `connections`, or none for both (an earlier release's).
    tools: Optional[list[str]] = None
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
    until = marks.mark(body.session_id, body.person, body.seconds, body.tools, access, body.unread)
    return {"ok": True, "session_id": body.session_id, "until": until}


@router.delete("/owner-sessions")
def forget(person: str = Query(min_length=1, max_length=200)):
    return {"ok": True, "person": person, "removed": marks.forget(person)}


class AgentName(BaseModel):
    target: str = Field(min_length=1, max_length=64)
    name: str = Field(max_length=1000)


# An Agent renamed from its page in Settings (#1569): Hermes's own set_profile_display_name, the profile id kept. A refusal
# says which in `detail.code`: empty, tooLong, secret or profile (422), missing (404).
@router.post("/agent-names")
def agent_name(body: AgentName):
    try:
        return {"ok": True, **names.rename(body.target, body.name)}
    except names.Invalid as error:
        raise HTTPException(status_code=422, detail={"code": error.code, "message": str(error)}) from None
    except names.Unknown:
        raise HTTPException(status_code=404, detail={"code": "missing"}) from None


# A profile that shows no name given one, as the install's pass over Agents names a profile gtmworks made without one
# (#2391); a profile that shows a name keeps it. Its own path, so an Engine whose plugin predates it answers 404 and no
# unconditional rename is ever mistaken for this one. The same checks and refusals as a rename.
@router.post("/agent-names/if-empty")
def agent_name_if_empty(body: AgentName):
    try:
        return {"ok": True, **names.rename(body.target, body.name, only_if_empty=True)}
    except names.Invalid as error:
        raise HTTPException(status_code=422, detail={"code": error.code, "message": str(error)}) from None
    except names.Unknown:
        raise HTTPException(status_code=404, detail={"code": "missing"}) from None


class PlanGrant(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    grant: str = Field(min_length=43, max_length=43)
    board: str = Field(min_length=36, max_length=36)
    card: str = Field(min_length=36, max_length=36)
    mention: str = Field(min_length=36, max_length=36)


@router.post("/plan-grants")
def plan_grant(body: PlanGrant):
    try:
        plan.give(body.session_id, body.grant, body.board, body.card, body.mention)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    return {"ok": True, "session_id": body.session_id}


@router.delete("/plan-grants")
def plan_grant_end(session_id: str = Query(min_length=1, max_length=200)):
    return {"ok": True, "session_id": session_id, "ended": plan.end(session_id)}


# What the team tools carried out, newest first, a session's own when it is named; by `after`, the acts after that one in
# the order they were kept, so a reader that missed a page reads on (#1134).
@router.get("/agent-acts")
def agent_acts(session: Optional[str] = Query(default=None, min_length=1, max_length=200),
               limit: int = Query(default=acts.NEWEST, ge=1, le=500),
               after: Optional[int] = Query(default=None, ge=0)):
    return {"acts": acts.listed(session, limit, after)}


class CardLine(BaseModel):
    card: str = Field(min_length=1, max_length=200)
    # A line's slug, or null for Whole Company.
    line: Optional[str] = Field(default=..., max_length=lines.SLUG_MAX)
    person: str = Field(min_length=1, max_length=lines.PERSON_MAX)
    # The board the Card is on (#2162), the default when none.
    board: Optional[str] = Field(default=None, max_length=64)


# A Card's line set and one counted comment left, in one write on the Engine's board (#1156). The Engine's own Kanban
# routes have no field for a tenant after a Card is made.
@router.post("/card-lines")
def card_line(body: CardLine):
    try:
        return {"ok": True, **lines.change(body.card, body.line, body.person, board=body.board)}
    except lines.Unknown:
        raise HTTPException(status_code=404, detail=f"Card {body.card} not found")
    except lines.Archived:
        raise HTTPException(status_code=409, detail=f"Card {body.card} is archived and keeps its line")
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


# A removed line's own Skill deleted from the Company's shared space (#1160). The Engine's own Skill routes make and
# rewrite a Skill but delete none.
@router.delete("/line-skills")
def line_skill(space: str = Query(min_length=1, max_length=64), slug: str = Query(min_length=1, max_length=lines.SLUG_MAX)):
    try:
        return {"ok": True, **lines.remove_skill(space, slug)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error))


# A profile's hub Skills, each with whether the hub has an update and whether it was changed where it is installed
# (#1259). The Engine's own hub routes update every hub Skill of a profile at once and say of none whether it has one.
@router.get("/hub-skills")
def hub_skills(target: str = Query(min_length=1, max_length=64), check: bool = True):
    try:
        return {"skills": hub.listed(target, check)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


class HubUpdate(BaseModel):
    target: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=64)
    # A Skill changed where it is installed is kept as it is unless the update is forced (hermes skills update --force).
    force: bool = False


# One hub Skill's update, started as the Engine starts its own hub actions; its end is the Engine's action status.
@router.post("/hub-updates")
def hub_update(body: HubUpdate):
    try:
        return hub.update(body.target, body.name, body.force)
    except hub.Unknown:
        raise HTTPException(status_code=404, detail=f"Skill {body.name} is not a hub Skill of {body.target}")
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


# The Library's writes in an Agent's own folder of the work folder (#1263, library.py). Each answer names the path inside
# that folder it changed, never a path of the sandbox; a refusal says which in `detail.code`.
def _library_refusal(error: Exception) -> HTTPException:
    if isinstance(error, ValueError):
        return HTTPException(status_code=422, detail={"code": "invalid", "message": str(error)})
    if isinstance(error, library.Missing):
        return HTTPException(status_code=404, detail={"code": "missing"})
    if isinstance(error, library.Exists):
        return HTTPException(status_code=409, detail={"code": "exists"})
    if isinstance(error, library.NotEmpty):
        return HTTPException(status_code=409, detail={"code": "notEmpty"})
    if isinstance(error, library.TooLarge):
        return HTTPException(status_code=413, detail={"code": "tooLarge", "limit": library.LIMIT})
    if isinstance(error, library.Cut):
        return HTTPException(status_code=400, detail={"code": "cut"})
    if isinstance(error, library.Changed):
        return HTTPException(status_code=409, detail={"code": "changed"})
    if isinstance(error, library.Unavailable):
        return HTTPException(status_code=503, detail={"code": "unavailable"})
    raise error


# One file, its bytes the request's body as they arrive, Content-Length named: one over the limit is refused before a byte
# is read.
@router.post("/library-files")
async def library_upload(request: Request, target: str = Query(min_length=1, max_length=64), name: str = Query(min_length=1, max_length=128),
                         folder: str = Query(default="", max_length=1200), replace: bool = Query(default=False),
                         expect: str | None = Query(default=None, max_length=64)):
    try:
        size = int(request.headers.get("content-length") or "")
    except ValueError:
        raise HTTPException(status_code=411, detail={"code": "length"})
    try:
        return {"ok": True, **await library.upload(target, folder, name, size, request.stream(), replace=replace, expect=expect)}
    except Exception as error:
        raise _library_refusal(error)


class LibraryFolder(BaseModel):
    target: str = Field(min_length=1, max_length=64)
    folder: str = Field(default="", max_length=1200)
    name: str = Field(min_length=1, max_length=128)


@router.post("/library-folders")
async def library_folder(body: LibraryFolder):
    try:
        return {"ok": True, **await library.make(body.target, body.folder, body.name)}
    except Exception as error:
        raise _library_refusal(error)


@router.delete("/library-files")
async def library_remove(target: str = Query(min_length=1, max_length=64), name: str = Query(min_length=1, max_length=128),
                         folder: str = Query(default="", max_length=1200)):
    try:
        return {"ok": True, **await library.remove(target, folder, name)}
    except Exception as error:
        raise _library_refusal(error)


# Every Agent profile's open sessions rebuild their system prompt once, on their next turn (#1923, prompts.py): the
# Engine's own profile-wide refresh epoch, recorded in each. The body is empty or `{}`; anything named in it is refused.
@router.post("/prompt-refreshes")
async def prompt_refresh(request: Request):
    raw = await request.body()
    try:
        asked = json.loads(raw) if raw.strip() else None
    except ValueError:
        raise HTTPException(status_code=422, detail="the body is empty or {}") from None
    try:
        # Each profile's state.db is written off the event loop, as a plain route of the dashboard runs.
        return {"ok": True, "profiles": await run_in_threadpool(prompts.refresh, asked)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except prompts.Unrecorded as error:
        raise HTTPException(status_code=500, detail={"code": "unrecorded", "profiles": error.args[0]}) from None


class Reads(BaseModel):
    paths: list[str] = Field(min_length=1, max_length=profile_reads.MAX)


# The Engine's own read routes of the list in profile_reads.py, answered in one call (#2478): each path is asked of the
# dashboard's own application in process, with the headers this request came with (so the Engine's own key check and
# profile scope are the ones every request meets), and answered as {path, status, body}. A path that is not on the list
# is refused for the whole call, 422, before any is asked.
@router.post("/reads")
async def reads(request: Request, body: Reads):
    try:
        asked = profile_reads.check(body.paths)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    import httpx
    kept = {name: value for name, value in request.headers.items()
            if name.lower() not in ("content-length", "content-type", "transfer-encoding", "accept-encoding", "connection")}
    transport = httpx.ASGITransport(app=request.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://engine", headers=kept, follow_redirects=False) as client:
        async def call(path: str):
            if path.startswith("/api/env/reveal?"):
                # A profile's key or address for a provider that lists its own models (profile_reads.REVEALED, #2499):
                # the Engine's own reveal route, which answers a POST.
                asked_for = parse_qs(urlsplit(path).query)
                answer = await client.post("/api/env/reveal", json={"key": asked_for["key"][0], "profile": asked_for["profile"][0]})
            else:
                answer = await client.get(path)
            try:
                return answer.status_code, answer.json()
            except ValueError:
                return answer.status_code, None
        return {"ok": True, "answers": await profile_reads.read(asked, call)}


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
