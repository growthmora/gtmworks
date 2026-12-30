"""The main Agent's tool that makes a Routine of the team start after other Agents' Routines (#5424, ADR 0099): what may be
chosen, who will read what is passed, and what the answer says. The choice itself is routine_after.py's.

Only an Administrator links two Agents' Routines, in their own message, as nobody else gives one Agent another's work. Its
answer names the Members who may talk to the waiting Agent and not to a source's, and sets nothing until the Administrator
says yes in their next message. The rules it shares with a Routine's settings on the screen are after_choice.py's."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime

from . import after_store, removals
from . import routine_after as after
from .after_choice import Refused, may_be_chosen, may_wait

TOOL = "gtmworks_start_after"
ACTIONS = ("set", "remove")
SCHEMA = {
    "name": TOOL,
    "description": ("Make a Routine of the team start when other Agents' Routines finish, with their results in hand: each day its "
                    "schedule names, it starts within two minutes after the last of them finished, and its own time becomes "
                    "the latest time. Use it when a Routine decides from what other Agents' Routines report, yours "
                    "included, instead of guessing a time late enough. It sets, changes or removes the choice. Only an "
                    "Administrator of the Company may ask for this, in their own message; for anyone else the tool refuses "
                    "and says why. When its answer asks something, nothing is set: ask the Administrator, and call it again "
                    "the same way only after they answer yes in a new message."),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "description": "set, which also replaces what was chosen before, or remove."},
            "agent": {"type": "string", "description": "The Agent whose Routine waits, as people call it. Your own name for a Routine of yours."},
            "routine": {"type": "string", "description": "The name of the Routine that waits."},
            "after": {"type": "array", "description": f"For set: every Routine it starts after, {after.MOST_SOURCES} at most.",
                      "items": {"type": "object", "required": ["agent", "routine"], "properties": {
                          "agent": {"type": "string", "description": "The Agent, as people call it."},
                          "routine": {"type": "string", "description": "The name of its Routine."}}}},
        },
        "required": ["action", "agent", "routine"],
    },
}


def routine(jobs: list[dict], agent: str, asked) -> dict:
    """The one Routine of an Agent called this."""
    wanted = " ".join(str(asked or "").split())
    if not wanted:
        raise Refused(f"Say which Routine of {agent}, by its name.")
    found = [job for job in jobs if job.get("id") == wanted] or [
        job for job in jobs if " ".join(str(job.get("name") or "").split()).casefold() == wanted.casefold()]
    if len(found) > 1:
        raise Refused(f"{agent} has several Routines called {wanted}. Ask for one of them to be renamed first.")
    if not found:
        raise Refused(f"{agent} has no Routine called {wanted}.")
    return found[0]


def readers(members, waits: str, sources: list[str]) -> tuple[list[str], dict[str, list[str]]]:
    """The Members other than Administrators who may talk to the waiting Agent, and of them each who may not talk to every
    source's Agent, with those Agents."""
    seeing = [one for one in members if one["role"] != "Administrator" and waits in one["agents"]]
    return [one["name"] for one in seeing], {one["name"]: hidden for one in seeing
                                             if (hidden := [name for name in dict.fromkeys(sources) if name != waits and name not in one["agents"]])}


def _asks(called: str, hidden: dict | None, waits: str) -> str:
    if hidden is None:
        who = f"Which Members may talk to {waits} could not be read just now, so who may read {waits}'s results and not the others' is not known."
    else:
        who = " ".join(f"{name} may talk to {waits} and not to {' or '.join(agents)}, and would read in {waits}'s results what "
                       f"{' and '.join(agents)} reported." for name, agents in hidden.items())
    return (f"Nothing is set yet. {who} Tell the Administrator so, ask whether {called} may be handed these results all the "
            "same, and call again the same way only after they answer yes in a new message.")


def _when(at: float, zone) -> str:
    return datetime.fromtimestamp(at, zone).strftime("%A %Y-%m-%d %H:%M")


def choose(args: dict, *, engine, find, jobs_of, members, session: str, person: str) -> tuple[dict, tuple | None]:
    """One call carried out: its answer, and the act for the Activity log (which names the Routine and no source, as its
    readers may not see every Agent), none when nothing changed. `find(name)` gives an
    Agent's profile and the name it is shown by, or raises `Refused`; `jobs_of(profile)` its Routines."""
    action = str(args.get("action") or "").strip().lower()
    if action not in ACTIONS:
        raise Refused(f"Say what to do: {' or '.join(ACTIONS)}.")
    profile, agent = find(args.get("agent"))
    job = routine(jobs_of(profile), agent, args.get("routine"))
    name = " ".join(str(job.get("name") or "").split()) or job["id"]
    called = after.called(agent, name)
    with engine.within(profile):
        here = after.After(engine, profile)
        if action == "remove":
            if after_store.get(job["id"]) is None and job.get("script") != after_store.script_name(job["id"]):
                raise Refused(f"{called} does not start after other Routines.")
            here.turn_off(job["id"])
            return ({"agent": agent, "routine": name, "starts_after": [],
                     "what_happens": f"{called} runs at its own time again, by its schedule, and is handed no other Routine's result."},
                    (profile, agent, name, "removed", job["id"]))
    may_wait(engine, profile, job, called)
    asked = args.get("after")
    if not isinstance(asked, list) or not asked or not all(isinstance(one, dict) for one in asked):
        raise Refused("Say which Routines it starts after: for each, the Agent and the name of its Routine.")
    sources, known = [], {}
    for one in asked:
        its, shown = find(one.get("agent"))
        known.setdefault(its, jobs_of(its))
        found = routine(known[its], shown, one.get("routine"))
        source = {"profile": its, "job": found["id"], "agent": shown, "name": " ".join(str(found.get("name") or found["id"]).split())}
        if source not in sources:
            sources.append(source)
    may_be_chosen(engine, profile, job, called, sources)
    # An Administrator may talk to every Agent, so a list that names this one nowhere calls it by another name.
    seeing, hidden = readers(members, agent, [one["agent"] for one in sources]) if any(agent in one["agents"] for one in members or []) else ([], None)
    others = any(one["profile"] != profile for one in sources)
    if others and (hidden is None or hidden):
        asks = hashlib.sha256(json.dumps([profile, job["id"], sorted((one["profile"], one["job"]) for one in sources), hidden]).encode()).hexdigest()
        if removals.heard(session, person, f"after:{asks}") != "yes":
            return {"agent": agent, "routine": name, "set": False, "ask": _asks(called, hidden, agent)}, None
        removals.done(session)
    with engine.within(profile):
        try:
            here.turn_on(job["id"], sources)
        except LookupError:
            raise Refused(f"{called} is not there any more.") from None
        told = _told(here, engine, job, called, sources)
    return ({"agent": agent, "routine": name, "set": True, "starts_after": [f"{one['agent']}: {one['name']}" for one in sources], **told,
             "who_reads": (f"Whoever may talk to {agent} can read what it is handed, in this Routine's results and runs: every Administrator"
                           + (f", {', '.join(seeing)}." if seeing else "." if hidden is not None else ", and Members who could not be read just now."))},
            (profile, agent, name, "set", job["id"]))


def _told(here, engine, job: dict, called: str, sources: list[dict]) -> dict:
    """What will happen, and by when, said from how today stands."""
    now = engine.now()
    day = here.day(job, now)
    names = ", ".join(after.called(one["agent"], one["name"]) for one in sources)
    told = {"what_happens": (f"On each day its schedule names, {called} starts within two minutes after the last of these finishes: {names}. "
                             "It is handed each one's answer of that day, or \"nothing to report\". One that finishes after the latest time "
                             "starts it once more, with everything. One that is paused, or not scheduled that day, is not waited for.")}
    latest = engine.fire(here.profile, job, day.start, day.end)
    if latest is None or latest <= now:
        after_today = after.moment(job.get("next_run_at"))
        latest = after_today if after_today and after_today > now else None
        if latest:
            day = here.day(job, latest)
    if after.is_off(job):
        told["latest"] = "The Routine is switched off, so it starts nothing until someone switches it on."
    elif latest:
        told["latest"] = (f"Its own time is now the latest time: the next is {_when(latest, day.zone)} ({getattr(day.zone, 'key', day.zone)}). "
                          "If something is still missing then, it runs and is told what is missing and why.")
        late = [one for one in sources if (found := engine.job(one["profile"], one["job"])) and not after.is_off(found)
                and (at := engine.fire(one["profile"], found, day.start, day.end)) is not None and at >= latest]
        if late:
            told["warning"] = (f"{', '.join(after.called(one['agent'], one['name']) for one in late)} is scheduled at the latest time or after it, so {called} "
                               "runs without it each day, and once more when it finishes. Offer to move one of the two.")
    return told
