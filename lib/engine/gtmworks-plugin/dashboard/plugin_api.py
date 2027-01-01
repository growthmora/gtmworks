"""The plugin's own route on the Engine's management listener (#884), mounted at /api/plugins/gtmworks/ behind the
Engine's key: gtmworks says, for the main Agent's profile (?profile=), which session is an Owner's, with the Company's
Members and the Agents each may talk to that the read tool answers who reads an Agent from (#3371), and takes a person's
marks off again when they stop being an Owner (#886); it reads what the team tools carried out (#1134), and what the
Company's Agents changed outside through Apps and what was refused (#5939, outward.py); for any Agent's
profile, that its MCP servers reload from their saved entries, a server added, removed or changed included, once no Run
of it is in progress (#2253, #1108, servers.py); a Card's Business line changed by a person, with the comment that counts
it (#1156, lines.py), a Card's title or description edited by a person with an event naming them
(#2977, edits.py), and a removed line's own Skill deleted from the Company's shared space (#1160, lines.py); and an App's one sign-in given to, and taken from, the Agents an Administrator
picked (#4449, app_sign_ins.py), which the Engine keeps per profile; and, for one profile, its hub Skills with whether each has an update, and the
update of one of them (#1259, hub.py), which the Engine's own hub routes do not offer, and how far its Skill locks got as
the Engine's own lock record keeps them (#2983, skill_locks.py), which its own Skill routes do not say, and its own
Skills renamed off a name gtmworks reserves for a shared Skill, each kept on the profile's record until the worker logs it
(#2983, #3126, reserved.py); and, for one profile, a file
uploaded, a folder made and a file or an empty folder deleted in its own folder of the Company's work folder, in the work
sandbox through the profile's ssh workspace (#1263, library.py), which the Engine mounts read-only; and, for any Agent's
profile, the grant of the Run a Member started by mentioning it on a Plan card, given and taken back (#1384, plan.py); an
Agent's profile given a new name to show, its id kept (#1569, names.py), which the Engine's management listener cannot
write for a named profile; and a refresh of the stored system prompt of every Agent profile's open sessions, so a Company
knowledge edit reaches them on their next turn (#1923, prompts.py); and many of the Engine's own read routes answered in
one call, so a Settings part reads every Agent's profile with one request instead of one per profile and route (#2478,
profile_reads.py), with the key and address of a provider that lists its own models among them (#2499); and an Agent's Team
chat watched as the Engine's own viewer, its turn's Steps carried to gtmworks live (#2081, team_watch.py); and a Turn its
person stopped marked as theirs on the bare boundary the Engine closed it with (#3194, stops.py); and a page of a
Conversation's own messages, read where its next Turn would be written and never in a sub-agent's session (#3534,
session_reads.py), and the session the Engine's resume of it lands on (#3558), and which of a
profile's sessions ended with a question to the person, with the Agent's last words (#4434), which the Engine's list never
says, and which of them name a file, as the Tasks of a board that hold one (#4814, cards.py), so the Library reads those
alone; and, for one profile, its latest failed turn for Settings › Usage's no-failed-run streak (#4041, usage_outcomes.py), and its
webhooks made to work on the Engine's one listener (#4203, webhooks.py); and, for one
profile, its Routines that run only when something is new, with when each last looked, and the run history of one without
the looks that woke nobody (#4204, look_store.py), the times a Routine that starts after others had run already (#5424), and a print of
what each of its Routines runs (#5427, routine_prints.py); and, for the
root profile's subscription accounts, each entry's email and whether the one provider-wide usage slot belongs to it
(#4163, subscription_accounts.py), and, for any profile, what each of its AI accounts can do now (#4438,
account_states.py), and which of its side jobs' chosen models were refused, another doing the work (#5481,
side_job_refusals.py). Only the hub check reaches out of the Engine, to the hub's own sources, as the
Engine's own hub routes do, and the subscription accounts route asks Anthropic's own profile route for a Claude token's
email. As the dashboard starts, what its first reads would wait for is loaded (#4510, warm.py)."""
from __future__ import annotations

import asyncio
import hmac
import importlib
import json
import logging
import os
import pathlib
import re
import sys
import time
import types
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from starlette.responses import StreamingResponse

# The dashboard imports this file on its own, so the plugin's modules beside its __init__.py are loaded here as a package of their
# own, where one may import another (store.py). The __init__.py itself is not run: it registers the Agents' tools.
_package = types.ModuleType("gtmworks_plugin")
_package.__path__ = [str(pathlib.Path(__file__).resolve().parent.parent)]
sys.modules[_package.__name__] = _package


def _beside(name: str):
    return importlib.import_module(f"{_package.__name__}.{name}")


agent_plugins = _beside("agent_plugins")
app_reach = _beside("app_reach")
app_sign_ins = _beside("app_sign_ins")
apps = _beside("apps")
marks = _beside("marks")
servers = _beside("servers")
acts = _beside("acts")
outward = _beside("outward")
lines = _beside("lines")
edits = _beside("edits")
hub = _beside("hub")
kept_commands = _beside("kept_commands")
session_store = _beside("session_store")
skill_locks = _beside("skill_locks")
reserved = _beside("reserved")
library = _beside("library")
plan = _beside("plan")
prompts = _beside("prompts")
names = _beside("names")
profile_reads = _beside("profile_reads")
teamchat = _beside("teamchat")
roster = _beside("roster")
cards = _beside("cards")
team_watch = _beside("team_watch")
stops = _beside("stops")
session_reads = _beside("session_reads")
session_search = _beside("session_search")
usage_outcomes = _beside("usage_outcomes")
quick_commands = _beside("quick_commands")
look_store = _beside("look_store")
routine_prints = _beside("routine_prints")
after_store = _beside("after_store")
routine_after = _beside("routine_after")
webhooks = _beside("webhooks")
webhook_secrets = _beside("webhook_secrets")
subscription_accounts = _beside("subscription_accounts")
account_states = _beside("account_states")
settings_files = _beside("settings_files")
warm = _beside("warm")
routine_history = _beside("routine_history")
routine_week = _beside("routine_week")
waiting = _beside("waiting")
side_job_refusals = _beside("side_job_refusals")
asked_calls = _beside("asked_calls")
pause = _beside("pause")
pause_ends = _beside("pause_ends")

router = APIRouter()


class Offered(BaseModel):
    provider: str = Field(min_length=1, max_length=64)
    models: Optional[list[str]] = None


class Member(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    role: str = Field(min_length=1, max_length=40)
    agents: list[str] = Field(default_factory=list, max_length=200)


class Mark(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    person: str = Field(min_length=1, max_length=200)
    seconds: Optional[int] = None
    # The tools this mark lets the session use (#1133, marks.py TOOLS), or none for every one (an earlier release's).
    tools: Optional[list[str]] = None
    # The Company's providers and the models each offers, as gtmworks's screens read them (#1134); a Provider the
    # Administrators switched off is not here. `unread` says the list could not be read, which is not the same as a
    # Company with no Providers.
    access: Optional[list[Offered]] = None
    unread: bool = False
    # The Company's Members and the Agents each may talk to, as the read tool answers them (#3371); null says gtmworks
    # could not read them, which is not a Company of no Members.
    members: Optional[list[Member]] = Field(default=None, max_length=1000)
    # The Company's default thinking level, which the make tool writes into a new Agent's own profile (#3986).
    effort: Optional[str] = Field(default=None, max_length=16)
    # The models offered come after the message (#4510, `/owner-sessions/offered`).
    pending: bool = False
    # Where the main Agent's webhooks take their events, .../<its id>/, for the webhook tool's answer (#5330).
    events: Optional[str] = Field(default=None, max_length=500)


class Settled(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    marked: float
    access: Optional[list[Offered]] = None
    unread: bool = False


@router.get("/owner-sessions")
def listed():
    return {"sessions": marks.listed()}


@router.post("/owner-sessions")
def mark(body: Mark):
    access = None if body.access is None else [{"provider": one.provider, "models": one.models} for one in body.access]
    members = None if body.members is None else [
        {"name": one.name, "role": one.role, "agents": list(one.agents)} for one in body.members]
    until, marked = marks.mark(body.session_id, body.person, body.seconds, body.tools, access, body.unread, members,
                               body.effort, body.pending, body.events)
    return {"ok": True, "session_id": body.session_id, "until": until, **({"pending": marked} if body.pending else {})}


# The models offered, given to the one mark that waits for them (#4510, marks.py `settle`).
@router.post("/owner-sessions/offered")
def mark_models(body: Settled):
    access = None if body.access is None else [{"provider": one.provider, "models": one.models} for one in body.access]
    return {"ok": True, "session_id": body.session_id, "settled": marks.settle(body.session_id, body.marked, access, body.unread)}


@router.delete("/owner-sessions")
def forget(person: Optional[str] = Query(default=None, min_length=1, max_length=200),
           session_id: Optional[str] = Query(default=None, min_length=1, max_length=200)):
    if person is not None and session_id is not None:
        raise HTTPException(status_code=422, detail="person or session_id, not both")
    if session_id is not None:
        return {"ok": True, "session_id": session_id, "removed": marks.forget_session(session_id)}
    if person is None:
        raise HTTPException(status_code=422, detail="person or session_id")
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


class Pause(BaseModel):
    act: str = Field(pattern="^(pause|lift)$")
    # The whole team (pause.py TEAM), or the profile of one Agent of it.
    scope: str = Field(min_length=1, max_length=64)
    person: str = Field(min_length=1, max_length=200)
    reason: str = Field(default="", max_length=1000)


def _paused(after: int) -> dict:
    # `now` before what it dates, so an answer never passes for newer than what it says; `last`: the newest line there is.
    now = time.time()
    return {"now": now, "standing": pause.standing(), "said": pause.said(after), "last": pause.last()}


@router.get("/pause")
def pause_read(profile: str = Query(min_length=1, max_length=64), after: int = Query(default=0, ge=0)):
    """What is paused of a Company's team (#5938, pause.py), and each press and lift after the last one gtmworks read."""
    if not pause.MAIN.match(profile) or not (home := pause_ends.root() / profile).is_dir():
        raise HTTPException(status_code=404, detail="not_found")
    with pause_ends.within(home):
        return _paused(after)


@router.post("/pause")
def pause_press(body: Pause, profile: str = Query(min_length=1, max_length=64), after: int = Query(default=0, ge=0)):
    """A person pauses or lifts; who may is gtmworks's to check before it asks. `changed` is false when it stood so already. What runs
    is ended by the two watches within seconds (pause_ends.py)."""
    if not pause.MAIN.match(profile) or not (home := pause_ends.root() / profile).is_dir():
        raise HTTPException(status_code=404, detail="not_found")
    with pause_ends.within(home):
        try:
            scope = pause.checked(home.parent, profile, body.scope)
        except pause.Unknown:
            raise HTTPException(status_code=404, detail="not_found") from None
        changed = (pause.press if body.act == "pause" else pause.lift)(scope, person=body.person, reason=body.reason)
        pause.settle(home.parent, profile)
        return {"changed": changed, **_paused(after)}


# What the Company's Agents changed outside through Apps, and what was refused, newest first (#5939, outward.py), asked of the main
# profile: the Agents the reader sees alone when ``agents`` names them, in a period by its two moments, and below ``before``.
@router.get("/outward-acts")
def outward_acts(agents: Optional[str] = Query(default=None, max_length=20000),
                 limit: int = Query(default=outward.NEWEST, ge=1, le=outward.MOST),
                 before: Optional[int] = Query(default=None, ge=0),
                 since: Optional[float] = Query(default=None), until: Optional[float] = Query(default=None)):
    from hermes_constants import get_hermes_home
    home = str(get_hermes_home())
    if not outward.MAIN.match(pathlib.Path(home).name):
        raise HTTPException(status_code=422, detail="the Company's main profile is named")
    whose = None if agents is None else [one for one in agents.split(",") if one]
    return outward.listed(home, limit, before, whose, since, until)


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


class CardEdit(BaseModel):
    card: str = Field(min_length=1, max_length=200)
    person: str = Field(min_length=1, max_length=edits.PERSON_MAX)
    # Exactly one of the two, and the text the person read of it. A title is checked against TITLE_MAX once stripped
    # (edits.py), so the room here leaves its spaces to that check.
    title: Optional[str] = Field(default=None, max_length=edits.TITLE_MAX * 2)
    body: Optional[str] = Field(default=None, max_length=edits.BODY_MAX)
    was: str = Field(max_length=edits.BODY_MAX)
    board: Optional[str] = Field(default=None, max_length=64)


# A Card's title or description edited by a person, with an `edited` event that names them, in one write (#2977). The
# Engine's own PATCH records no one.
@router.post("/card-edits")
def card_edit(body: CardEdit):
    try:
        return {"ok": True, **edits.edit(body.card, body.person, title=body.title, body=body.body, was=body.was, board=body.board)}
    except edits.Unknown:
        raise HTTPException(status_code=404, detail=f"Card {body.card} not found")
    except edits.Stale:
        raise HTTPException(status_code=409, detail=f"Card {body.card} changed since it was read")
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


# The root profile's subscription accounts (#4163): each oauth entry gtmworks lists, its entry id, the email it is
# signed in with (or null) and whether the Engine's one provider-wide usage slot belongs to it. Never a token, a token
# preview, an account number or any other claim. The server leaves the email out for every Role but an Administrator.
@router.get("/subscription-accounts")
def subscription_account_list():
    return subscription_accounts.accounts()


# What each AI account this profile runs on can do now (#4438): working, out of quota, signed out or its key refused, for
# the alert that the Agents stopped. Never a label, a token or an error's text (gtmworks-plugin/account_states.py).
@router.get("/account-states")
def account_state_list(profile: str = Query(default="default", max_length=64)):
    return account_states.read(profile)


class QuickCommand(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    target: str = Field(min_length=2, max_length=232)


# An Agent profile's alias quick commands (#3707 closing slice), kept in its config.yaml quick_commands: listed, added
# and removed; a shell entry is never written or shown (gtmworks-plugin/quick_commands.py).
@router.get("/quick-commands")
def quick_commands_list(profile: str = Query(default="default", max_length=64)):
    try:
        return {"commands": quick_commands.listed(profile)}
    except quick_commands.Invalid as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except quick_commands.Missing:
        raise HTTPException(status_code=404, detail="Profile not found") from None


@router.put("/quick-commands")
def quick_command_add(body: QuickCommand, profile: str = Query(default="default", max_length=64)):
    try:
        return {"ok": True, "command": quick_commands.add(profile, body.name, body.target)}
    except quick_commands.Invalid as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except quick_commands.Exists as error:
        raise HTTPException(status_code=409, detail=f"Quick command '{error}' already exists.") from None
    except quick_commands.Missing:
        raise HTTPException(status_code=404, detail="Profile not found") from None
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error)) from None


@router.delete("/quick-commands")
def quick_command_remove(profile: str = Query(default="default", max_length=64), name: str = Query(min_length=1, max_length=32)):
    try:
        return {"ok": True, "name": quick_commands.remove(profile, name)}
    except quick_commands.Invalid as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except quick_commands.Missing:
        raise HTTPException(status_code=404, detail=f"Quick command '{name}' not found.") from None
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error)) from None


# A profile's hub Skills, each with whether the hub has an update and whether it was changed where it is installed
# (#1259). The Engine's own hub routes update every hub Skill of a profile at once and say of none whether it has one.
@router.get("/hub-skills")
def hub_skills(target: str = Query(min_length=1, max_length=64), check: bool = True):
    try:
        return {"skills": hub.listed(target, check)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


# How far a profile's Skill locks got, as the Engine's own lock record keeps them (#2983, skill_locks.py): for each Skill
# whose record has the key, whether it is locked. A Skill left out was never locked there. The Engine's own routes say
# only locked or not, so an unlock a person made and a lock that never landed read the same.
@router.get("/skill-locks")
def skill_lock_records(target: str = Query(min_length=1, max_length=64)):
    try:
        return {"locks": skill_locks.recorded(target)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except skill_locks.Unreadable as error:
        raise HTTPException(status_code=500, detail=f"The profile's lock record cannot be read: {error}")


class Reserved(BaseModel):
    target: str = Field(min_length=1, max_length=64)
    names: list[str] = Field(min_length=1, max_length=len(reserved.RESERVED))


# Each of a profile's own Skills that holds a name gtmworks reserves for a shared Skill, renamed to <name>-own (#2983,
# reserved.py): its text kept, its lock taken off, so the shared Skill loads for that profile. The Engine's own Skill
# routes neither rename nor delete a Skill, and its Skills list shows the shared one over a profile's own.
@router.post("/reserved-skills")
def reserved_skills(body: Reserved):
    try:
        return {"ok": True, **reserved.rename(body.target, body.names)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error))


# The renames a profile's record keeps (#3126, reserved.py): done and not yet logged, and those an earlier start stopped part
# way. A Company's shared space is renamed only for a Skill gtmworks did not write, so its worker reads its renames here.
@router.get("/reserved-skills")
def reserved_skills_kept(target: str = Query(min_length=1, max_length=64)):
    try:
        return {"ok": True, **reserved.kept(target)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except (RuntimeError, OSError) as error:
        raise HTTPException(status_code=500, detail=str(error))


class Renamed(BaseModel):
    from_: str = Field(alias="from", min_length=1, max_length=64)
    to: str = Field(min_length=1, max_length=64)


class Logged(BaseModel):
    target: str = Field(min_length=1, max_length=64)
    renamed: list[Renamed] = Field(min_length=1, max_length=64)


# The renames the worker wrote to the Activity log, taken off the profile's record so no later start answers them again
# (#3126): a rename stays answered until this says it was logged, so a lost answer or a stopped worker still logs it once.
@router.post("/reserved-skills/logged")
def reserved_skills_logged(body: Logged):
    try:
        return {"ok": True, "logged": reserved.acknowledge(body.target, [{"from": row.from_, "to": row.to} for row in body.renamed])}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except (RuntimeError, OSError) as error:
        raise HTTPException(status_code=500, detail=str(error))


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


class Stopped(BaseModel):
    profile: str = Field(min_length=1, max_length=64)
    session_id: str = Field(min_length=1, max_length=200)
    after: Optional[int] = Field(default=None, gt=0)


# A Turn its person stopped (#3194, stops.py): the bare failed-turn boundary the Engine closed that Turn with (the Turn
# after the row `after` names, else the session's newest) takes the stop's mark, once gtmworks has seen it end; anything
# else is left alone.
@router.post("/turn-stops")
async def turn_stop(stopped: Stopped):
    try:
        # The profile's state.db is written off the event loop, as a plain route of the dashboard runs.
        return {"ok": True, "marked": await run_in_threadpool(stops.mark, stopped.profile, stopped.session_id, stopped.after)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None


# A page of one session's messages as the Engine's own read answers it (GET /api/sessions/{id}/messages, order=latest), but
# never landing in a sub-agent's session (#3534, session_reads.py): the same store opened read-only, the same rows and the
# same display projection, from the Engine's own route module.
@router.get("/session-messages")
async def session_messages(profile: str = Query(min_length=1, max_length=64), session: str = Query(min_length=1, max_length=200),
                           limit: int = Query(default=50, ge=1, le=session_reads.MOST), offset: int = Query(default=0, ge=0),
                           include_compacted: bool = False, inline_images: bool = True):
    if not session_reads.PROFILE.match(profile) or not session_reads.SESSION.match(session):
        raise HTTPException(status_code=422, detail="a profile and a stored session are named")
    read = await asyncio.to_thread(session_store.read, profile, lambda db: session_reads.page(
        db, session, offset=offset, limit=limit, include_compacted=include_compacted))
    if read is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return await _page_shown(profile, read, limit, offset, inline_images)


async def _page_shown(profile: str, read, limit: int, offset: int, inline_images: bool) -> dict:
    from hermes_cli.web_routers import sessions as engine_sessions
    landed, messages = read
    shown = await asyncio.to_thread(session_reads.shown, engine_sessions._project_for_display, messages,
                                    home=engine_sessions._history_profile_home(profile), inline_images=inline_images)
    return {"session_id": landed, "profile": engine_sessions._serving_profile(profile), "messages": shown,
            "pagination": {"limit": limit, "offset": offset, "order": "latest", "returned": len(shown)}}


# An Agent's Team chat as a page opens it (#4510, teamchat.py): the name its profile is marked with, its Bot Chat's session
# (null when the Engine's own roster is to say), and, with a `limit`, that session's newest page as `session-messages`
# answers it. One read of one profile, where the socket's `profiles.list` read every profile the Engine has.
@router.get("/bot-chat")
async def bot_chat(profile: str = Query(min_length=1, max_length=64), limit: int = Query(default=0, ge=0, le=session_reads.MOST)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.web_routers import sessions as engine_sessions
    from persistence.conversation.sessions import INTERNAL_LISTING_SOURCES

    def found(db):
        session = teamchat.chat_in(db, INTERNAL_LISTING_SOURCES)
        return session, session_reads.page(db, session, offset=0, limit=limit, include_compacted=True) if session and limit else None
    session, read = await asyncio.to_thread(session_store.read, profile, found)
    name = await asyncio.to_thread(teamchat.name_in, engine_sessions._history_profile_home(profile))
    return {"name": name, "session": session, "page": await _page_shown(profile, read, limit, 0, True) if read else None}


# The messages of an Agent's Team chat whose Turn waits for a person's answer now, by the delivery each came as (#5081,
# waiting.py): read beside the Runs whose Members are told. No word of what is asked is in it.
@router.get("/waiting")
def waiting_now(profile: str = Query(min_length=1, max_length=64)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(profile):
        return {"waiting": waiting.now()}


# The side jobs whose chosen model its Provider refused while another did the work (#5481, side_job_refusals.py), read beside
# the choices themselves for Settings. No word of the refusal is in it.
@router.get("/side-job-refusals")
def side_job_refusal_list(profile: str = Query(min_length=1, max_length=64)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(profile):
        return {"refusals": side_job_refusals.now()}


# The whole call an open Permission request of a private Conversation asks about, whose Turn this process runs (#5144,
# asked_calls.py). A Team chat's is the gateway's to say, on its own listener.
@router.get("/asked-call")
def asked_call(request: str = Query(min_length=1, max_length=120)):
    if not asked_calls.REQUEST.match(request):
        raise HTTPException(status_code=422, detail="a request is named")
    return {"call": asked_calls.read(request)}


# One message of a session as `session-messages` shows it, by the number gtmworks draws it under or by its row, with how many
# are newer (#4414, session_reads.py find): what a file a message names is opened from, however long ago it was named.
@router.get("/session-message")
async def session_message(profile: str = Query(min_length=1, max_length=64), session: str = Query(min_length=1, max_length=200),
                          message: Optional[int] = Query(default=None, ge=0), below: int = Query(default=0, ge=0, le=session_reads.MOST_BELOW),
                          row: Optional[int] = Query(default=None, ge=1), inline_images: bool = True):
    if not session_reads.PROFILE.match(profile) or not session_reads.SESSION.match(session) or (message is None) == (row is None):
        raise HTTPException(status_code=422, detail="a profile, a stored session and one message are named")
    from hermes_cli.web_routers import sessions as engine_sessions
    read = await asyncio.to_thread(session_store.read, profile, lambda db: session_reads.find(
        db, session, message=message, below=below, row=row))
    if read is None:
        raise HTTPException(status_code=404, detail="Session not found")
    landed, found = read
    shown = await asyncio.to_thread(session_reads.shown, engine_sessions._project_for_display, [each for _, each in found],
                                    home=engine_sessions._history_profile_home(profile), inline_images=inline_images)
    return {"session_id": landed, "profile": engine_sessions._serving_profile(profile),
            "found": [{"offset": offset, "message": each} for (offset, _), each in zip(found, shown, strict=True)]}


def _of_board(board: str, read):
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", board):
        raise HTTPException(status_code=422, detail="a board is named")
    told = read()
    if told is None:
        raise HTTPException(status_code=404, detail=f"board {board!r} does not exist")
    return {"cards": told}


# Many Tasks of one board read whole in one answer (#4510, cards.py): those a board's own answer cannot say enough of.
@router.get("/cards")
def cards_whole(task: list[str] = Query(min_length=1, max_length=cards.MOST), board: str = Query(default="default", min_length=1, max_length=64),
                words: int = Query(default=0, ge=0, le=cards.WORDS)):
    return _of_board(board, lambda: cards.whole(board, task, words=words))


# The ids of a board's Tasks an Agent's file may be on, archived ones too (#4814, cards.py): those the Library reads.
@router.get("/cards-with-files")
def cards_with_files(board: str = Query(default="default", min_length=1, max_length=64)):
    return _of_board(board, lambda: cards.with_files(board, session_reads.names_file))


def _named(profile: list[str]) -> list[str]:
    if not all(session_reads.PROFILE.match(name) for name in profile):
        raise HTTPException(status_code=422, detail="profiles are named")
    return profile


# The Abouts and the projects of the Agents a page's sidebar shows, each in one answer (#4510, roster.py).
@router.get("/abouts")
def agent_abouts(profile: list[str] = Query(min_length=1, max_length=roster.MOST)):
    return {"abouts": roster.abouts(_named(profile))}


@router.get("/projects")
def agent_projects(profile: list[str] = Query(min_length=1, max_length=roster.MOST)):
    return {"projects": roster.projects(_named(profile))}


# The rows of a session its files are listed from, however long it is (#4482, session_reads.py files), as `session-messages`
# shows them: the Files tab's list. `more` says older ones are left, asked for with how many were told (`skip`).
@router.get("/session-files")
async def session_files(profile: str = Query(min_length=1, max_length=64), session: str = Query(min_length=1, max_length=200),
                        skip: int = Query(default=0, ge=0)):
    if not session_reads.PROFILE.match(profile) or not session_reads.SESSION.match(session):
        raise HTTPException(status_code=422, detail="a profile and a stored session are named")
    from hermes_cli.web_routers import sessions as engine_sessions
    home = engine_sessions._history_profile_home(profile)
    read = await asyncio.to_thread(session_store.read, profile, lambda db: session_reads.files(
        db, session, skip=skip, show=lambda rows: session_reads.shown(engine_sessions._project_for_display, rows, home=home, inline_images=False)))
    if read is None:
        raise HTTPException(status_code=404, detail="Session not found")
    landed, messages, more = read
    return {"session_id": landed, "profile": engine_sessions._serving_profile(profile), "messages": messages, "more": more}


class SessionMarks(BaseModel):
    profile: str = Field(min_length=1, max_length=64)
    session: str = Field(min_length=1, max_length=200)


# Where the Engine's resume of a Conversation's session lands (#3558, session_reads.py made_ready), which gtmworks holds the
# resume to; 404 for a session the store does not hold. `marked` named the sub-agents' rows that were given a lost mark back:
# Hermes's walk needs none since v1.1.0, so it is empty, and stays for the pages of the release before.
@router.post("/session-marks")
async def session_marks(asked: SessionMarks):
    if not session_reads.PROFILE.match(asked.profile) or not session_reads.SESSION.match(asked.session):
        raise HTTPException(status_code=422, detail="a profile and a stored session are named")
    landed = await run_in_threadpool(session_store.read, asked.profile, lambda db: session_reads.made_ready(db, asked.session))
    if landed is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"ok": True, "session_id": landed, "marked": []}


class SessionsAsked(BaseModel):
    profile: str = Field(min_length=1, max_length=64)
    sessions: list[str] = Field(min_length=1, max_length=session_reads.MOST_ASKED)


async def _of_sessions(asked: SessionsAsked, read):
    if not session_reads.PROFILE.match(asked.profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.web_routers import sessions as engine_sessions
    try:
        return {"sessions": await asyncio.to_thread(session_store.read, asked.profile,
                                                    lambda db: read(db, asked.sessions, engine_sessions))}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None


# Which of the named sessions name a file of the Agent's (#4814, session_reads.py with_files): those the Library reads. A POST
# only for the length of the list.
@router.post("/sessions-with-files")
async def sessions_with_files(asked: SessionsAsked):
    return await _of_sessions(asked, lambda db, sessions, _engine: session_reads.with_files(db, sessions))


# Which of the named sessions ended with a question to the person, and each one's last words (#4434, session_reads.py
# last_words): one row a session, from the profile's store opened read-only. A POST only for the length of the list.
@router.post("/session-words")
async def session_words(asked: SessionsAsked):
    from gateway import response_filters
    return await _of_sessions(asked, lambda db, sessions, engine: session_reads.last_words(db, sessions, engine._project_for_display, response_filters))


# What each of these rows of a session's messages is now (#4477, session_reads.py rows_now): the message's own uid, and the row
# that holds it once the Engine wrote the session's rows again. 404 for a session the store does not hold.
@router.get("/session-rows")
async def session_rows(profile: str = Query(min_length=1, max_length=64), session: str = Query(min_length=1, max_length=200),
                       row: list[int] = Query(min_length=1, max_length=session_reads.MOST_ROWS)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    try:
        told = await asyncio.to_thread(session_store.read, profile,
                                       lambda db: session_reads.rows_now(db, session, row))
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    if told is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return {"rows": told}


# The profile's latest failed turn (#4041), read from its own store, for Settings › Usage's no-failed-run streak:
# `{lastFailedAt}` is the epoch second of the Engine's newest failed-turn boundary not marked by a person's stop, or null.
@router.get("/usage-outcomes")
async def get_usage_outcomes(profile: str = Query(min_length=1, max_length=64)):
    if not usage_outcomes.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    return await asyncio.to_thread(session_store.read, profile, usage_outcomes.read)


# The profile's Routines that run only when something is new (#4204), as its rows show them: what each looks at, when it
# last looked, how that ended and how many wake-ups it saved. The looks themselves are the gateway's (routine_looks.py).
@router.get("/routine-looks")
def routine_looks(profile: str = Query(min_length=1, max_length=64)):
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(profile):
        return {"looks": look_store.listed(_ended_as)}


# What each of the profile's Routines runs, as one print (#5427, routine_prints.py): a standing permission holds for a Routine as
# it was when an Administrator allowed it.
@router.get("/routine-prints")
def routine_prints_of(profile: str = Query(min_length=1, max_length=64)):
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(profile):
        return {"prints": routine_prints.listed()}


# The profile's Routines that start after other Agents' Routines (#5424, ADR 0099), as their rows show them: how each source
# stands today, by its own profile's ledger, and the waiting Routine's own last run.
@router.get("/routine-after")
def routine_after_of(profile: str = Query(min_length=1, max_length=64)):
    from hermes_cli.web_server_profiles import _config_profile_scope
    with _config_profile_scope(profile):
        return {"after": routine_after.After(routine_after.Engine(), profile).rows()}


class _Again(BaseModel):
    at: str = Field(min_length=1, max_length=40)


# A one-time Routine set to run again, as the Engine's own `cron resume <job> --at <time>` does (cron/jobs.py rearm_oneshot): its
# routes refuse a new time for a finished job and offer no other way. It refuses a repeating one, a time gone by and a live run.
@router.post("/routine-again/{job}")
def routine_again(job: str, body: _Again, profile: str = Query(min_length=1, max_length=64)):
    if not look_store.JOB.match(job):
        raise HTTPException(status_code=422, detail="a Routine is named")
    from hermes_cli.web_server_cron import _mutate_cron_for_profile
    try:
        again = _mutate_cron_for_profile(profile, "rearm_oneshot", job, body.at)
    except ValueError as refused:
        raise HTTPException(status_code=400, detail=str(refused)) from None
    if not again:
        raise HTTPException(status_code=404, detail="no such Routine")
    return again


# How a Routine's run ended: by the Engine's own ledger, and by what the looks kept of it once the ledger forgot it.
def _ended_as(run: str) -> str | None:
    from cron.executions import get_execution
    return (get_execution(run) or {}).get("status") or look_store.ended_as(run)


# One Routine's run history, as the Engine's own route answers it (GET /api/cron/jobs/<id>/runs), each run with how it
# ended (`ended_as`) from the Engine's own ledger: the Engine's rows name a stopped run and leave a failed one, and one a
# restart cut off, looking like any that finished. With `looks`, a Routine whose gate may leave its Agent asleep (one that runs only when
# something is new, or that starts after others): without the fires that woke nobody, as the Engine lists one row for every fire and such a Routine would show nothing else. With `before`,
# the runs that started before it, however many came since (routine_history.py); `more` says whether any is older still.
@router.get("/routine-runs/{job}")
def routine_runs(job: str, profile: str = Query(min_length=1, max_length=64), limit: int = Query(default=20, ge=1, le=100), looks: bool = True,
                 before: float | None = Query(default=None, gt=0)):
    if not look_store.JOB.match(job):
        raise HTTPException(status_code=422, detail="a Routine is named")
    from cron.executions import list_executions
    from hermes_cli.web_routers import cron
    from hermes_cli.web_server_profiles import _config_profile_scope
    asked = routine_history.FULL if looks or before else min(limit + 1, routine_history.FULL)
    newest = cron._list_cron_job_runs_sync(job, profile, asked)["runs"]
    rows, more = session_store.read(profile, lambda db: routine_history.page(
        newest, asked, lambda most, place: db.job_runs(job, most, place), limit, before, look_store.ran if looks else lambda row: True))
    with _config_profile_scope(profile):
        ended = {run["id"]: run["status"] for run in list_executions(job_id=job, limit=500)}
        for run in {row.get("cron_execution_id") for row in rows} - ended.keys() - {None}:
            ended[run] = _ended_as(run)
    return {"runs": [{**row, "ended_as": ended.get(row.get("cron_execution_id"))} for row in rows], "limit": limit, "more": more}


# What the profile's Routines did since a time, in one answer (#4510, routine_week.py).
@router.get("/routine-week")
def routine_week_of(profile: str = Query(min_length=1, max_length=64), since: int = Query(ge=0)):
    from cron.executions import list_executions
    from hermes_cli.web_routers import cron
    from hermes_cli.web_server_profiles import _config_profile_scope
    jobs = cron._list_cron_jobs_sync(profile)
    with _config_profile_scope(profile):
        claims = list_executions(limit=routine_week.LEDGER)
    def history(job: dict) -> list:
        return routine_runs(job["id"], profile, routine_week.RUNS, job.get("script") in (look_store.script_name(job["id"]), after_store.script_name(job["id"])), None)["runs"]
    return routine_week.read(jobs, claims, history, since)


# The profile's sessions of the last `days`, only the columns Settings › Usage counts by, in one answer.
@router.get("/usage-sessions")
async def get_usage_sessions(profile: str = Query(min_length=1, max_length=64), days: int = Query(ge=1, le=365)):
    if not usage_outcomes.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    return await asyncio.to_thread(session_store.read, profile, lambda db: usage_outcomes.sessions(db, days))


class Reads(BaseModel):
    paths: list[str] = Field(min_length=1, max_length=profile_reads.MAX)


# The Engine's own read routes of the list in profile_reads.py, answered in one call (#2478): each path is asked of the
# dashboard's own application in process, with the headers this request came with (so the Engine's own key check and
# profile scope are the ones every request meets), and answered as {path, status, body}. A path that is not on the list
# is refused for the whole call, 422, before any is asked. A caller that accepts lines is sent each answer as it lands, one
# JSON object a line; any other gets them all at once, as gtmworks's web before the lines did, which an update runs beside
# this plugin for a moment.
LINES = "application/x-ndjson"


def _store_mark(profile: str, route: str = ""):
    """What says a profile's session store was written: its database's and write-ahead log's times and sizes."""
    from hermes_cli.web_server_sessions import _session_db_path_for_profile
    store = pathlib.Path(_session_db_path_for_profile(profile))
    # A week of Routines is made from the profile's jobs and the Engine's ledger of their runs too.
    cron = [store.parent / "cron" / name for name in ("jobs.json", "executions.db", "executions.db-wal")] if route.endswith("/routine-week") else []
    marks = []
    for file in (store, store.with_name(store.name + "-wal"), *cron):
        try:
            at = file.stat()
            marks.append((at.st_mtime_ns, at.st_size))
        except FileNotFoundError:
            marks.append(None)
    return tuple(marks) if marks[0] else None


unchanged = profile_reads.Unchanged(profile_reads.Unchanged.USAGE, _store_mark, stands=lambda path, body: "/routine-week?" not in path or not routine_week.going(body))
# A Company of 40 Agents, each with its seven settings reads, and as many again.
settled = profile_reads.Unchanged(profile_reads.Unchanged.SETTINGS, settings_files.of, most=600)

# Only in the dashboard's own process. The gateway mounts this file too, with the dashboard's own module loaded (the Engine's
# gateway/run_api.py `ensure`): there the warm-up would load every platform and profile beside the Agents' Runs, and a gateway
# that restarts alone would remove the folders of sign-ins open in the dashboard (#5652).
if kept_commands.serving() == "dashboard":
    warm.start()
    app_sign_ins.clear_apart()

# What gtmworks reads of a listed session (lib/engine/sessions.mjs sessionOf).
LISTED = ("id", "title", "preview", "last_active", "last_activity_at", "started_at", "archived", "message_count", "input_tokens",
          "output_tokens", "cache_read_tokens", "cache_write_tokens", "parent_session_id", "_branched_from")


def _list_mark(profile: str) -> str:
    """What names a profile's session store as it is now, for a read that asks whether it was written since."""
    held = _store_mark(profile)
    return "" if held is None else ".".join("-" if one is None else f"{one[0]}.{one[1]}" for one in held)


# Which of many profiles' stores were not written since each was last read (#4510), each named as `<profile>~<mark>`: the
# sidebar and the worker ask it of every Agent at once, and most Agents did nothing in between. A profile the Engine does not
# have is not among them, so its own read says so.
@router.get("/session-marks")
def session_marks(seen: list[str] = Query(min_length=1, max_length=100)):
    unchanged = []
    for one in seen:
        profile, _, mark = one.partition("~")
        try:
            if mark and _list_mark(profile) == mark:
                unchanged.append(profile)
        except HTTPException:
            continue
    return {"unchanged": unchanged}


# The newest sessions of a profile as the Engine's own list answers them (web_routers/sessions.py get_sessions, archived ones
# included), only the columns gtmworks reads, up to a thousand in one answer; or that nothing was written to the profile's
# store since the caller's last read, named by the `mark` that read was given. The sidebar reads every Agent's list each 15 s
# while anyone has a page open and the worker each 5 s, and most Agents did nothing in between: over HTTP each was a list
# of up to ten pages, about 160 KB each with every column.
# `chat` is the profile's Bot Chat where the list does not reach it: an Agent whose Routines run every hour has a hundred
# newer sessions in four days, and the sidebar marks the Team chat from this row.
@router.get("/session-list")
def session_list(profile: str = Query(min_length=1, max_length=64), limit: int = Query(default=100, ge=1, le=1000),
                 mark: str = Query(default="", max_length=200)):
    # Taken before the read, so a write during it is never missed.
    now = _list_mark(profile)
    if now and now == mark:
        return {"unchanged": True, "mark": now}
    def found(db):
        listed, total = db.recent(limit)
        chat = next((row for row in listed if row.get("title") == teamchat.TITLE), None)
        if chat is None and total > len(listed) and (held := db.titled(teamchat.TITLE)):
            chat = next(iter(db.listed([held["id"]])), None)
        return {"mark": now, "total": total, "chat": _listed(chat) if chat else None, "sessions": [_listed(row) for row in listed]}
    return session_store.read(profile, found)


def _listed(row) -> dict:
    # The store keeps its flags as 0 and 1; the Engine's own list says them as JSON does.
    return {name: bool(row[name]) if name == "archived" else row[name] for name in LISTED if name in row}


class NamedSessions(BaseModel):
    profile: str = Field(min_length=1, max_length=64)
    sessions: list[str] = Field(min_length=1, max_length=1000)


# The same row of each session named, by the Engine's own read of a listed row by its id (session_store.py
# `listed`): a person's Conversations are found by their ids however many newer sessions the profile
# holds. A year of Routines makes thousands, and a Conversation past the newest thousand had no title and no archived mark.
# A session the store does not hold is left out. A POST only for the length of the list.
@router.post("/sessions-named")
def sessions_named(asked: NamedSessions):
    if not session_reads.PROFILE.match(asked.profile) or not all(session_reads.SESSION.match(one) for one in asked.sessions):
        raise HTTPException(status_code=422, detail="a profile and stored sessions are named")
    rows = session_store.read(asked.profile, lambda db: db.listed(asked.sessions))
    return {"sessions": [_listed(row) for row in rows]}


class SessionSearch(BaseModel):
    profile: str = Field(min_length=1, max_length=64)
    q: str = Field(min_length=2, max_length=200)
    sessions: list[str] = Field(default=[], max_length=session_search.MOST_ASKED)
    limit: int = Field(default=session_search.MOST_FOUND, ge=1, le=session_search.MOST_FOUND)
    chat: bool = False


class SessionSearches(BaseModel):
    q: str = Field(min_length=2, max_length=200)
    # Each a SessionSearch without its words, read by itself, so one that is malformed refuses no other.
    profiles: list[dict] = Field(min_length=1, max_length=session_search.MOST_PROFILES)


# The words of the sessions named, and of no other (session_search.py): the Engine's own search answers the 100 best hits of
# every session of the profile, so on an Agent many people talk to a person's own were not among them. A POST only for the
# length of the list. A hit names the message it is in (`message`), as `session-messages` shows it, where the chat's page draws one.
# With `chat`, the words said in the profile's Bot Chat too (#5082), each with its message, in the one answer: `said`, empty
# for a profile that has no such chat.
@router.post("/session-search")
def sessions_searched(asked: SessionSearch):
    if not session_reads.PROFILE.match(asked.profile) or not (asked.sessions or asked.chat) or not all(session_reads.SESSION.match(one) for one in asked.sessions):
        raise HTTPException(status_code=422, detail="a profile and stored sessions are named")

    from persistence.conversation.sessions import INTERNAL_LISTING_SOURCES

    def with_messages(hits):
        """Each hit's row as `session-messages` shows it."""
        rows = [one["row"] for one in hits if "row" in one]
        if not rows:
            return hits
        from hermes_cli.web_routers import sessions as engine_sessions
        shown = session_reads.shown(engine_sessions._project_for_display, rows,
                                    home=engine_sessions._history_profile_home(asked.profile), inline_images=False)
        told = ({name: each[name] for name in session_search.SAID_FIELDS if each.get(name) is not None} for each in shown)
        return [{**{name: value for name, value in one.items() if name != "row"}, **({"message": next(told)} if "row" in one else {})} for one in hits]

    def said_in_chat(db):
        chat = teamchat.chat_in(db, INTERNAL_LISTING_SOURCES, archived=True)
        hits = session_search.said(db, asked.q, chat) if chat else []
        rows = iter(session_reads.as_sent(db, db.landing(chat), [one["row"] for one in hits if "row" in one]) if hits else [])
        return with_messages([{**one, "row": next(rows)} if "row" in one else one for one in hits])

    def found(db):
        answer = {"hits": with_messages(session_search.find(db, asked.q, asked.sessions, limit=asked.limit)) if asked.sessions else []}
        if asked.chat:
            # A Team chat that cannot be searched is told so (null), and takes nothing from the person's own hits.
            try:
                answer["said"] = said_in_chat(db)
            except Exception as failed:  # noqa: BLE001
                logging.getLogger(__name__).warning("a Team chat could not be searched: %s", type(failed).__name__)
                answer["said"] = None
        return answer

    return session_store.read(asked.profile, found)


# The same search of many profiles at once, each with its own sessions and its Team chat or not: the search box asks for every Agent
# a person is shown, and with 20 of them the 20 requests took most of its time. Each is answered as `session-search`
# answers it, by itself (`read`): one that is missing, cannot be read or does not end in time says so with its `status`, and takes
# nothing from the others.
@router.post("/session-searches")
async def profiles_searched(asked: SessionSearches):
    def answer(one: dict) -> dict:
        try:
            return {"status": 200, "read": sessions_searched(SessionSearch(**{**one, "q": asked.q}))}
        except HTTPException as refused:
            return {"status": refused.status_code}
        except Exception as failed:  # noqa: BLE001
            logging.getLogger(__name__).warning("a profile could not be searched: %s", type(failed).__name__)
            return {"status": 500}

    read = await session_search.together(asked.profiles, lambda one: run_in_threadpool(answer, one))
    return {"profiles": [{"profile": one.get("profile"), **(each or {"status": 504})} for one, each in zip(asked.profiles, read)]}


@router.post("/reads")
async def reads(request: Request, body: Reads):
    try:
        asked = profile_reads.check(body.paths)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    import httpx
    lines = LINES in request.headers.get("accept", "")
    kept = {name: value for name, value in request.headers.items()
            if name.lower() not in ("accept", "content-length", "content-type", "transfer-encoding", "accept-encoding", "connection")}
    transport = httpx.ASGITransport(app=request.app)

    async def env_of(profile: str) -> dict:
        # The profile's .env as the Engine's reveal route reads it: its own load_env under its own profile scope, on a
        # worker thread (hermes_cli/web_routers/config_env.py reveal_env_var). Not the route itself, which admits
        # five reveals per 30 s for the whole process (profile_reads.py); an unknown profile is the scope's own 404.
        from hermes_cli.config import load_env
        from hermes_cli.web_routers._common import scoped_to_thread
        return await scoped_to_thread(profile, load_env)

    def client() -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=transport, base_url="http://engine", headers=kept, follow_redirects=False)

    def calling(through: httpx.AsyncClient):
        async def call(path: str):
            if path.startswith("/api/env/reveal?"):
                # A profile's key or address for a provider that lists its own models (profile_reads.REVEALED, #2499).
                try:
                    return await profile_reads.reveal(path, env_of)
                except HTTPException as refused:
                    return refused.status_code, {"detail": refused.detail}
            answer = await through.get(path)
            if lines:
                # The route's own JSON text, passed on as it is (profile_reads.line); an answer that is no JSON has none.
                return answer.status_code, answer.text if "json" in answer.headers.get("content-type", "") else None
            try:
                return answer.status_code, answer.json()
            except ValueError:
                return answer.status_code, None
        return call

    if lines:
        async def landing():
            async with client() as through:
                call = calling(through)
                async for answer in profile_reads.stream(asked, lambda path: unchanged.answer(path, lambda path: settled.answer(path, call)), ready=settled.ready):
                    yield profile_reads.line(answer)
        return StreamingResponse(landing(), media_type=LINES)
    async with client() as through:
        return {"ok": True, "answers": await profile_reads.read(asked, calling(through))}


# An Agent's webhooks (#4203, ADR 0078, gtmworks-plugin/webhooks.py): asked after each change made through the Engine's own
# webhook routes, and to read them. It makes the Engine's listener answer for them and gives them back, without a secret.
@router.post("/webhooks")
def webhooks_settle(profile: str = Query(max_length=64)):
    try:
        return {"ok": True, "webhooks": webhooks.settle(profile)}
    except webhooks.Invalid:
        raise HTTPException(status_code=422, detail="Not an Agent's profile") from None
    except webhooks.Missing:
        raise HTTPException(status_code=404, detail="Unknown profile") from None


class SecretCopy(BaseModel):
    copy_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    # The Administrator who pressed; none only asks whether it may still be copied.
    person: Optional[str] = Field(default=None, min_length=1, max_length=200)


# The secret of a webhook made in a chat (#5330, gtmworks-plugin/webhook_secrets.py), on the main Agent's profile: given once,
# within the hour, to gtmworks's server for the Administrator who pressed the control under the reply. Never logged. The act
# is kept first: a copy that no line of the Activity log would tell of is not given.
@router.post("/webhook-secrets")
def webhook_secret(body: SecretCopy):
    if body.person is None:
        return {"ok": True, "waits": webhook_secrets.waits(body.copy_id)}
    def kept(profile: str, webhook: str) -> None:
        acts.add("gtmworks_manage_webhook", f"secret:{body.copy_id}", body.person, profile, "", webhook, old="secret_copied", new="")
    taken = webhook_secrets.take(body.copy_id, webhooks.held, kept)
    return {"ok": True, "secret": taken and taken["secret"], "webhook": taken and taken["webhook"], "profile": taken and taken["profile"]}


class Restart(BaseModel):
    server: str = Field(pattern=servers.SERVER.pattern)


class AgentPlugin(BaseModel):
    act: str = Field(max_length=16)
    name: Optional[str] = Field(default=None, max_length=64)
    sha: Optional[str] = Field(default=None, max_length=40)
    # The keys the box's own fields hold, by the names the plugin declares. They are kept where Hermes keeps an Agent's keys
    # and are never answered, written to a log or named in an error (agent_plugins.py).
    keys: Optional[dict[str, str]] = Field(default=None, max_length=20, repr=False)
    on: Optional[bool] = None
    again: Optional[str] = Field(default=None, max_length=200)


# An Agent's plugins from Hermes's catalogue (#4564, agent_plugins.py): what one is before it is installed, the install, the
# switch, the removal, the list, and this process made to run what the profile names. A refusal answers 409 with its word.
def _agent_plugins(profile: str, body: dict) -> dict:
    from hermes_cli.web_server_profiles import _config_profile_scope
    if not agent_plugins.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="profile")
    try:
        with _config_profile_scope(profile):
            return agent_plugins.act(body)
    except agent_plugins.Refused as error:
        raise HTTPException(status_code=409, detail={"why": error.why, "said": error.said}) from None
    except ValueError:
        raise HTTPException(status_code=422, detail="act") from None


@router.get("/agent-plugins")
def agent_plugin_list(profile: str = Query(min_length=1, max_length=64)):
    return _agent_plugins(profile, {"act": "list"})


@router.post("/agent-plugins")
def agent_plugin(body: AgentPlugin, profile: str = Query(min_length=1, max_length=64)):
    return _agent_plugins(profile, body.model_dump())


@router.post("/server-restarts")
def restart(body: Restart):
    return {"ok": True, "server": body.server, "asked": servers.ask(body.server)}


class AppSignIn(BaseModel):
    app: str = Field(min_length=1, max_length=64)
    # The Agents' profiles the step is for: those picked, the one a sign-in finished in, or those that lose it.
    profiles: list[str] = Field(min_length=1, max_length=500)


# One sign-in of an App for every Agent an Administrator picked (#4449, ADR 0080, app_sign_ins.py). `join` gives the
# picked Agents the sign-in there is, `share` gives one that just finished to all of them, `leave` takes it away and
# `prune` removes those of deleted Agents. An answer names profiles and whether there is a sign-in, never a value. The
# Agents that have it load the App again at their next turn, as a server that lost its sign-in waits until it is asked to.
def _app_sign_in(step):
    try:
        done = step()
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    except TimeoutError as error:
        raise HTTPException(status_code=503, detail=str(error)) from None
    return {"ok": True, **done}


def _loaded_again(app: str, done: dict) -> dict:
    if done["shared"]:
        for profile in done["profiles"]:
            servers.ask_in(app_sign_ins.home_of(profile), [app])
    return done


# The Apps an Agent has on that nobody has signed in to yet (#4621, apps.py waiting), by whether a token is kept and never
# by a value: a failed first try leaves none, where a sign-in that worked once and was taken back at the vendor leaves its own.
@router.get("/app-sign-ins/waiting")
def app_sign_ins_waiting(profile: str = Query(min_length=1, max_length=64)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.web_routers import sessions as engine_sessions
    return {"apps": apps.waiting(engine_sessions._history_profile_home(profile))}


class Reached(BaseModel):
    app: str = Field(min_length=1, max_length=64)


# Whether an App that just listed its tools can read from its own service (#5145, app_reach.py).
@router.post("/app-reach")
def app_reaches(body: Reached, profile: str = Query(min_length=1, max_length=64)):
    if not session_reads.PROFILE.match(profile):
        raise HTTPException(status_code=422, detail="a profile is named")
    from hermes_cli.mcp_config import _get_mcp_servers
    from hermes_cli.web_routers.mcp import _profile_secret_scope
    with _profile_secret_scope(profile):
        entry = _get_mcp_servers().get(body.app)
        if not isinstance(entry, dict):
            raise HTTPException(status_code=404, detail="the profile has no such App")
        return app_reach.reaches(body.app, entry)


class NewSignIn(BaseModel):
    app: str = Field(min_length=1, max_length=64)
    profile: str = Field(min_length=1, max_length=64)


# A new sign-in of an App, run by the Engine in a folder of its own (app_sign_ins.py begin), so the sign-in an Agent works
# on stays as it is until the new one has finished. It answers as the Engine's own route does (POST
# /api/mcp/servers/<App>/auth): the flow's state and the vendor's page. The Engine's routes follow, finish and end it.
@router.post("/app-sign-ins/start")
async def app_sign_in_start(body: NewSignIn):
    from hermes_cli.mcp_config import _get_mcp_servers, _resolve_mcp_server_config
    from hermes_cli.web_routers.mcp import _profile_secret_scope
    from tools.mcp.auth.flows import exception_message

    def begun():
        app_sign_ins.home_of(body.profile)
        # The values the entry names are the profile's, which the folder has none of.
        with _profile_secret_scope(body.profile):
            entry = _get_mcp_servers().get(body.app)
            cfg = _resolve_mcp_server_config(dict(entry)) if isinstance(entry, dict) else {}
        return app_sign_ins.begin(body.app, body.profile, cfg)

    try:
        flow = await run_in_threadpool(begun)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    try:
        await flow.wait_for_authorization_url(timeout=app_sign_ins.PAGE_SECONDS)
    except Exception as error:  # noqa: BLE001 - whatever it is, no page came; the flow says why
        flow.mark_error(exception_message(error), cancelled=True)
    return flow.snapshot()


@router.post("/app-sign-ins/join")
def app_sign_in_join(body: AppSignIn):
    return _app_sign_in(lambda: _loaded_again(body.app, app_sign_ins.join(body.app, body.profiles)))


@router.post("/app-sign-ins/share")
def app_sign_in_share(body: AppSignIn):
    return _app_sign_in(lambda: _loaded_again(body.app, app_sign_ins.share(body.app, body.profiles[0])))


@router.post("/app-sign-ins/leave")
def app_sign_in_leave(body: AppSignIn):
    return _app_sign_in(lambda: app_sign_ins.leave(body.app, body.profiles))


@router.post("/app-sign-ins/prune")
def app_sign_in_prune():
    return _app_sign_in(lambda: app_sign_ins.prune() or {})


# An Agent's Team chat watched (#2081, ADR 0041 items 4 and 8, team_watch.py): a socket that attaches to the profile's own
# Bot Chat with the Engine's gateway client and carries the chat's frames out. It is a WebSocket, which the dashboard's
# plugin gate admits without a credential check of its own (hermes_cli/web_server_dashboard.py PluginApiWebSocketGate:
# "the route's own credential check"), so the route checks the Engine's key itself, as /api/ws does, before it accepts. The
# caller names a profile; the session is the profile's canonical Bot Chat, never a name from the caller.
@asynccontextmanager
async def _gateway(profile: str):
    """The Engine's own viewer connection for the profile's gateway, as hermes_cli's dashboard dials it for a session edit
    (web_server_sessions.py _mutate_via_gateway_owner): discovered, never started."""
    from pathlib import Path
    from hermes_cli.gateway_client import GatewayClientError, connect_gateway
    from hermes_cli.gateway_runtime import attachable, discover_gateway_endpoint
    from hermes_cli.web_server_cron import _cron_profile_home
    home = Path(_cron_profile_home(profile)[1])
    discovery = await asyncio.to_thread(discover_gateway_endpoint, home, timeout=5)
    if not attachable(discovery) or discovery.endpoint is None:
        raise GatewayClientError("Gateway not attachable")
    async with connect_gateway(endpoint=discovery.endpoint) as client:
        yield client


# The goals and loops of a paused Agent's chats are held here, where the private ones run (#5938), by the one dashboard process.
if kept_commands.serving() == "dashboard":
    pause_ends.watch_chats(_gateway)


async def _close(websocket: WebSocket, code: int = 1000, reason: Optional[str] = None) -> None:
    """Close an accepted socket. A page that is already gone (WebSocketDisconnect) or a socket already closed (Starlette's
    RuntimeError) is closed, not a fault: raised, the server writes its whole traceback to the Engine's log (#4502)."""
    try:
        await websocket.close(code=code, reason=reason)
    except (WebSocketDisconnect, RuntimeError):
        pass


@router.websocket("/team-chat-watch")
async def team_chat_watch(websocket: WebSocket, profile: str = Query(default="", max_length=64), token: str = Query(default="", max_length=512)):
    key = os.environ.get("HERMES_DASHBOARD_SESSION_TOKEN", "")
    if not key or not hmac.compare_digest(token.encode(), key.encode()):
        await websocket.close(code=4401)
        return
    await websocket.accept()

    async def chat_of(name: str):
        return await asyncio.to_thread(teamchat._canonical, name)

    try:
        await team_watch.watch(websocket, profile, chat_of=chat_of, connect=_gateway)
    except team_watch.Refused as refused:
        await _close(websocket, code=4004, reason=refused.reason)
        return
    except Exception:  # noqa: BLE001 - a gateway that cannot be reached or drops ends the watch; gtmworks attaches again
        await _close(websocket, code=1011, reason="gateway")
        return
    await _close(websocket)
