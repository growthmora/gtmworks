"""The main Agent's work on webhooks, asked for in a chat (#5330, ADR 0078): make one, list them, change one, switch it off or
on, test it, delete it and put its secret into a Vercel project (vercel_env.py), for the main Agent or any Agent of the team. Who may ask is decided before this module
(``manage_webhook`` in __init__.py, writers.py): only a turn an Administrator's own message started.

Hermes keeps all of it, in the route it has for each webhook (webhooks.py): its secret, prompt, events, filters, Skills, tools
and the Routine it hands events to. A webhook does its work in one of three ways:

- it starts a Run directly, with one Skill at most, as Hermes loads one for a route (gateway/platforms/webhook.py). The result
  is kept with that Run;
- it hands its events to a Routine the Agent has, whose own Skills, tools and place for the result hold. ``batch`` is always
  set, or an event that comes while the Routine runs is lost;
- it hands them to a Routine made for it alone (``own_routine``), when the result goes to the Agent's Team chat, where Hermes
  delivers no webhook's Run, or when it loads more than one Skill. No schedule starts that Routine (routines.ON_EVENT), it has
  the webhook's power, and it is deleted with the webhook.
"""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from . import removals, routines, teamchat, vercel_env, webhook_secrets, webhooks

logger = logging.getLogger(__name__)
TOOL = "gtmworks_manage_webhook"
ACTIONS = ("make", "list", "change", "switch_off", "switch_on", "test", "delete", "put_in_vercel")
# The kind of act each is in the Activity log; put_in_vercel names its own, one for each variable (vercel_env.py).
ACTS = {"make": "made", "change": "changed", "switch_off": "switched_off", "switch_on": "switched_on", "test": "tested", "delete": "deleted"}
NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
PROMPT_LIMIT = 4000
EVENTS, EVENT_LIMIT, SKILLS, FILTER_LIMIT, FILTER_DEPTH = 20, 200, 10, 4000, 5
OPERATORS = ("equals", "not_equals", "contains", "in", "regex", "exists", "missing")
PORT, CALL_TIME = 8644, 10
CHOOSE_POWER = ("Say which power the webhook has. \"full\": its runs have everything a Routine of the Agent has, its Apps, files "
                "and terminal included; choose it when the Company's own systems write the event, as a payment or a sale. "
                "\"read\": its runs only search the web, read pages and images, and answer; choose it when the event carries "
                "words of a customer or anyone else outside, as a form or a message, unless the Administrator asked for full. "
                "Nothing is made yet.")
WHERE = ("Say where each result goes: to_team_chat true for the Agent's Team chat, false to keep it with the run. When the "
         "Administrator did not say, ask them first.")
REAL_WORK = ("A test sends a signed event through the webhook's real address and the Agent does its real work with it: nothing "
             "is sent yet. Tell the Administrator so first, then call again with told set to true.")
SECRET_NOTE = ("The secret the sender signs with is not in this answer and you never have it: under your reply an Administrator "
               "gets a control that copies it once, within an hour. Tell them to paste it into the sending system with the "
               "address, and never ask for it in the chat.")
ROUTINE_WORDS = "An outside system sent events to your webhook \"{name}\". Do what is written with them below, once for each event."
TEAM_CHAT = "Each result arrives in {agent}'s Team chat, read by everyone who sees {agent}."
UNOPENED = ("{agent}'s Team chat could not be opened, so each result is kept with its run and reaches no chat. Say so, and that "
            "it can be asked for again.")
KEPT = "Each result is kept with its run, and no chat gets it."
THEIRS = "Each result goes where the Routine \"{routine}\" sends its own."
SCANNED = ("Hermes checks what it hands a Routine and starts no run for a batch in which any event holds words that read as "
           "an order to an Agent. When strangers write the event, a webhook that starts its Run directly is safer.")

SCHEMA = {
    "name": TOOL,
    "description": (
        "Manage webhooks, the addresses an outside system (a form, a shop, a payment service) sends an event to so that an Agent "
        "does its work: make, list, change, switch_off, switch_on, test and delete, for you or any Agent of the team. When the sender "
        "runs on Vercel, put_in_vercel writes the webhook's secret into that project's environment variables, so nobody copies it "
        "by hand. Do the "
        "work here and never send a person to a settings page for it. Only an Administrator of the Company may ask, in their "
        "own message. Before you make one, know what the Agent does with each event, who writes the event's words (that "
        "decides its power) and where the result goes; ask only for what you cannot tell. The answer holds the address for "
        "the sender; the secret is never in it. A change keeps the address and the secret."),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(ACTIONS)},
            "agent": {"type": "string", "description": "The Agent whose webhook it is, by its name. Leave it out for yourself; "
                                                       "for list, leaving it out lists every Agent's."},
            "name": {"type": "string", "description": "The webhook's short name: small English letters, digits, - and _, "
                                                      "64 at most, for example new-orders."},
            "power": {"type": "string", "enum": ["full", "read"],
                      "description": ("Needed to make one. full: its runs have everything a Routine of the Agent has, Apps "
                                      "included; for events the Company's own systems write, as a payment. read: its runs only read "
                                      "and answer; for events that carry a customer's or a stranger's words. An Administrator "
                                      "may open one to full by asking. Tell them which you chose and why.")},
            "prompt": {"type": "string", "description": ("What the Agent does with each event, written for that Agent. {field} or "
                                                         "{part.field} puts that part of the event in the words; with none, the "
                                                         "whole event follows them.")},
            "events": {"type": "array", "items": {"type": "string"},
                       "description": "The kinds of event it takes, as the sender names them, for example order.paid. Empty for every kind."},
            "filters": {"type": "array", "items": {"type": "object"},
                        "description": ("Only an event that passes every one of these starts work. Each is {\"field\": \"order.total\", and one of "
                                        "\"equals\", \"not_equals\", \"contains\", \"in\" (a list), \"regex\", \"exists\" (true or false), "
                                        "\"missing\" (true)}, or {\"any\": [...]}, {\"all\": [...]}, {\"not\": {...}}. Empty for none.")},
            "skills": {"type": "array", "items": {"type": "string"}, "description": "Skills of that Agent its runs load, by name. Empty for none."},
            "routine": {"type": "string",
                        "description": ("To hand the events to a Routine that Agent already has, its name: the Routine then runs with "
                                        "every event that waits, with its own tools, Skills and place for the result, so its power is full. "
                                        "Leave it out to start a run for each event; empty to stop handing them to one.")},
            "to_team_chat": {"type": "boolean",
                             "description": ("Needed to make one without a routine. true: each result arrives in that Agent's Team chat, which "
                                             "every Administrator and every Member who sees the Agent reads. false: it is kept with the "
                                             "run. When the person did not say where, ask them before calling.")},
            "event": {"type": "object", "description": "For test: the event to send, like one the sender would."},
            "told": {"type": "boolean", "description": "For test: true once you told the Administrator that the Agent does its real work with it."},
            "project": {"type": "string", "description": ("For put_in_vercel: the Vercel project's name or id. The Administrator names it, the "
                                                          "variable and the environment: ask for any they did not name, and never choose one.")},
            "variable": {"type": "string", "description": "For put_in_vercel: the variable the secret goes into, for example WEBHOOK_SECRET."},
            "environment": {"type": "string", "enum": list(vercel_env.ENVIRONMENTS), "description": "For put_in_vercel: where the variable holds."},
            "address_variable": {"type": "string", "description": ("For put_in_vercel, when they want the webhook's address written too: the "
                                                                   "name of a second variable for it.")},
            "team": {"type": "string", "description": "For put_in_vercel: the Vercel team's id or short name, when the project is in one."},
        },
        "required": ["action"],
    },
}


class Refused(Exception):
    """Why nothing was done, in words the Agent can say."""


def address(events: object, profile: str, name: str) -> str | None:
    """The webhook's public address, from the main Agent's own as gtmworks sent it with the mark (.../<Agent's id>/), which an
    Agent's profile names its id in; None when gtmworks sent none."""
    if not isinstance(events, str) or not events.endswith("/"):
        return None
    if profile.startswith("ag-"):
        events = f"{events[:-1].rsplit('/', 1)[0]}/{uuid.UUID(profile[3:])}/"
    return f"{events}{name}"


ITS_OWN = ("This Routine belongs to a webhook, which starts it, and is changed and deleted with it. An Administrator asks the "
           "Company's main Agent to change the webhook.")


def its_own(args) -> str | None:
    """Why a call of Hermes's scheduling tool is refused: it changes a Routine made for a webhook alone, whose tools are the
    webhook's power, and only an Administrator chooses that."""
    if not isinstance(args, dict) or str(args.get("action") or "").strip().lower() in ("", "create", "list", "run"):
        return None
    from hermes_cli.webhook import _load_subscriptions
    own = {str(route.get("cron_job")) for route in _load_subscriptions().values()
           if isinstance(route, dict) and route.get("own_routine") is True}
    if not own:
        return None
    from cron.jobs import resolve_job_ref
    job = resolve_job_ref(str(args.get("job_id") or ""))
    return ITS_OWN if job and str(job.get("id")) in own else None


def _filters(asked) -> list[dict]:
    asked = [asked] if isinstance(asked, dict) else asked
    if not isinstance(asked, list) or len(json.dumps(asked)) > FILTER_LIMIT:
        raise Refused("Give the filters as a short list.")
    for one in asked:
        _filter(one, 1)
    return asked


def _filter(spec, depth: int) -> None:
    """Hermes reads a rule it does not know as one that never passes (webhook_filters.py), which would lose every event."""
    if not isinstance(spec, dict) or depth > FILTER_DEPTH:
        raise Refused("A filter is an object with a field and one comparison, or any, all or not of such objects.")
    if len(spec) == 1:
        kind, inner = next(iter(spec.items()))
        if kind in ("all", "any") and isinstance(inner, list) and inner:
            for one in inner:
                _filter(one, depth + 1)
            return
        if kind == "not":
            return _filter(inner, depth + 1)
    field = spec.get("field")
    chosen = [key for key in spec if key != "field"]
    if not isinstance(field, str) or not field.strip() or len(chosen) != 1 or chosen[0] not in OPERATORS:
        raise Refused(f"Each filter names a field of the event and exactly one of: {', '.join(OPERATORS)}.")
    how, value = chosen[0], spec[chosen[0]]
    if how == "in" and not (isinstance(value, list) and value):
        raise Refused("The filter \"in\" takes a list of values.")
    if how == "exists" and not isinstance(value, bool) or how == "missing" and value is not True:
        raise Refused("The filter \"exists\" takes true or false, and \"missing\" takes true.")
    if how == "regex":
        try:
            re.compile(value if isinstance(value, str) and len(value) <= EVENT_LIMIT else None)
        except (re.error, TypeError):
            raise Refused("The filter's regex could not be read.") from None


def _words(value, most: int, length: int, what: str) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(one, str) for one in value):
        raise Refused(f"Give the {what} as a list of names.")
    found = list(dict.fromkeys(one.strip() for one in value if one.strip()))
    if len(found) > most or any(len(one) > length for one in found):
        raise Refused(f"Give at most {most} {what}, each {length} characters at most.")
    return found


def _skills(profile: str, asked) -> list[str]:
    found = _words(asked, SKILLS, EVENT_LIMIT, "Skills")
    if found:
        from tools.skills_tool import find_all_skills
        with webhooks._home_of(profile):
            there = {one["name"] for one in find_all_skills()}
        if absent := [one for one in found if one not in there]:
            raise Refused(f"The Agent has no Skill named {', '.join(absent)}.")
    return found


def _routine(profile: str, asked: str) -> dict:
    # One made for another webhook is not a Routine to hand events to: it goes with its own.
    own = {one["routine"]["id"] for one in webhooks.settle(profile) if one["routine"] and one["routine"]["own"]}
    found = [job for job in routines.listed(profile) if str(job.get("name") or "").strip().casefold() == asked.casefold()
             and str(job.get("id")) not in own]
    if len(found) != 1:
        raise Refused(f"The Agent has {'several Routines' if found else 'no Routine'} named {asked}.")
    if found[0].get("enabled") is False:
        raise Refused(f"The Routine {asked} is off, so an event could not start it.")
    return found[0]


def _asked(profile: str, args: dict) -> dict:
    """What the call names, checked; a choice it does not name is not there."""
    given: dict = {}
    if args.get("power") is not None:
        if args["power"] not in (webhooks.FULL, webhooks.READ):
            raise Refused(CHOOSE_POWER)
        given["power"] = args["power"]
    if args.get("prompt") is not None:
        given["prompt"] = str(args["prompt"]).strip()
        if not given["prompt"] or len(given["prompt"]) > PROMPT_LIMIT:
            raise Refused(f"Say what the Agent does with each event, in {PROMPT_LIMIT} characters at most.")
    if args.get("events") is not None:
        given["events"] = _words(args["events"], EVENTS, EVENT_LIMIT, "kinds of event")
    if args.get("filters") is not None:
        given["filters"] = _filters(args["filters"]) or None
    if args.get("skills") is not None:
        given["skills"] = _skills(profile, args["skills"])
    if args.get("to_team_chat") is not None:
        if not isinstance(args["to_team_chat"], bool):
            raise Refused(WHERE)
        given["to_team_chat"] = args["to_team_chat"]
    if args.get("routine") is not None:
        name = " ".join(str(args["routine"]).split())
        given["routine"] = _routine(profile, name) if name else None
    if given.get("routine") and (given.get("skills") or given.get("to_team_chat")):
        raise Refused("A Routine loads its own Skills and sends its result where it is set to: leave out skills and "
                      "to_team_chat, or leave out the routine.")
    return given


def _state(route: dict | None) -> dict:
    """The choices of a webhook as it is, by the names `_asked` gives them."""
    if route is None:
        return {"power": None, "prompt": "", "events": [], "filters": None, "skills": [], "routine": None, "to_team_chat": False}
    routine = route["routine"]
    own = bool(routine and routine["own"])
    return {**{key: route[key] for key in ("power", "prompt", "events", "filters", "skills")},
            "routine": routine if routine and not own else None, "to_team_chat": own and routine["to_team_chat"]}


def _wanted(now: dict, given: dict) -> dict:
    wanted = {**now, **given}
    if given.get("to_team_chat") and "routine" not in given:
        wanted["routine"] = None
    if wanted["routine"]:
        if given.get("skills"):
            raise Refused("This webhook hands its events to a Routine, which loads its own Skills. To load others, stop handing "
                          "them to it with an empty routine.")
        if wanted["power"] == webhooks.READ:
            raise Refused("A Routine the Agent already has runs with all its tools, so a webhook that hands events to it has full "
                          "power. Leave the routine out for one that only reads and answers, or choose full.")
        wanted["skills"], wanted["to_team_chat"] = [], False
    return wanted


def _own_routine(profile: str, name: str, wanted: dict, held: str | None) -> str:
    """The Routine made for this webhook alone, as the webhook now is; answers its id."""
    deliver = routines.TEAM_CHAT if wanted["to_team_chat"] else routines.DELIVER
    tools = None if wanted["power"] == webhooks.FULL else webhooks.READ_TOOLS
    if held:
        routines.change(profile, held, {"skills": wanted["skills"], "deliver": deliver, "enabled_toolsets": tools})
        return held
    return routines.create(profile, f"Webhook: {name}", ROUTINE_WORDS.format(name=name), routines.ON_EVENT, None, deliver,
                           wanted["skills"], tools)["id"]


def _save(profile: str, agent: str, name: str, before: dict | None, wanted: dict) -> tuple[str, str]:
    """The webhook written as it is wanted; answers where its result goes, in words, and its secret for the control alone."""
    held = before and before["routine"] and before["routine"]["own"] and before["routine"]["name"] and before["routine"]["id"] or None
    unopened = wanted["to_team_chat"] and not teamchat.open_chat(profile, agent)
    if unopened:
        wanted["to_team_chat"] = False
    own = not wanted["routine"] and (wanted["to_team_chat"] or len(wanted["skills"]) > 1)
    job = _own_routine(profile, name, wanted, held) if own else wanted["routine"] and str(wanted["routine"]["id"])

    def become(route: dict) -> dict:
        if not route:
            route = {"description": f"Webhook: {name}", "secret": secrets.token_urlsafe(32), "deliver": "log",
                     "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        for key in ("cron_job", "batch", "own_routine", "filters"):
            route.pop(key, None)
        return {**route, "power": wanted["power"], "prompt": wanted["prompt"], "events": wanted["events"],
                "skills": [] if job else wanted["skills"], **({"filters": wanted["filters"]} if wanted["filters"] else {}),
                **({"cron_job": job, "batch": {}} if job else {}), **({"own_routine": True} if own else {})}
    try:
        written = webhooks.change(profile, name, become, new=before is None)
    except Exception:
        if own and not held:
            routines.remove(profile, job)
        raise
    where = (UNOPENED if unopened else TEAM_CHAT if wanted["to_team_chat"] else
             THEIRS.replace("{routine}", str(wanted["routine"].get("name"))) if wanted["routine"] else KEPT).format(agent=agent)
    return f"{where} {SCANNED}" if job else where, written["secret"]


def _make(profile, agent, name, args, events) -> tuple[dict, str]:
    if args.get("power") not in (webhooks.FULL, webhooks.READ):
        raise Refused(CHOOSE_POWER)
    if _found(profile, name):
        raise Refused(f"{agent} has a webhook named {name} already. Choose another name, or change that one: its address and secret stay.")
    given = _asked(profile, args)
    if "prompt" not in given:
        raise Refused("Say what the Agent does with each event.")
    if not given.get("routine") and "to_team_chat" not in given:
        raise Refused(WHERE)
    where, secret = _save(profile, agent, name, None, _wanted(_state(None), given))
    try:
        secret_copy = webhook_secrets.offer(profile, name, secret)
        told = SECRET_NOTE
    except Exception:  # noqa: BLE001 - the webhook is made; one with no way to its secret is made again
        logger.warning("gtmworks: a new webhook's secret was not offered", exc_info=True)
        secret_copy, told = None, ("The control that copies the secret could not be made. Say so, and offer to delete the webhook and "
                                   "make it again.")
    return ({"made": True, **_shown(profile, name, events), "secret_copy": secret_copy, "result": where, "secret": told}, given["power"])


def _change(profile, agent, name, args, events) -> tuple[dict, str | None]:
    before = _required(profile, agent, name)
    given = _asked(profile, args)
    raw = webhooks.held(profile)[name]
    if raw.get("deliver_only") is True:
        raise Refused(f"{name} only sends its words on and starts no Agent: it was made with Hermes's own command and is changed there.")
    if raw.get("power") is None and before["power"] == webhooks.FULL and "power" not in given:
        raise Refused(f"{name} was made with Hermes's own command, with tools of its own. {CHOOSE_POWER.replace('made', 'changed')}")
    now = _state(before)
    wanted = _wanted(now, given)

    def plain(state: dict, key: str):
        return state[key] and str(state[key]["id"]) if key == "routine" else state[key]
    changed = [key for key in now if plain(now, key) != plain(wanted, key)]
    if raw.get("power") is None and "power" in given and "power" not in changed:
        changed.append("power")
    if not changed:
        return {"changed": [], **_shown(profile, name, events)}, None
    where, _secret = _save(profile, agent, name, before, wanted)
    if "to_team_chat" in changed and not wanted["to_team_chat"] and not now["to_team_chat"]:
        changed.remove("to_team_chat")
    said = [wanted["power"] if key == "power" else key for key in changed]
    return ({"changed": changed, **_shown(profile, name, events), "result": where,
             "note": "The address and the secret are as they were."}, ",".join(said) or None)


def _switch(profile, agent, name, on: bool, events) -> tuple[dict, str | None]:
    before = _required(profile, agent, name)
    if before["enabled"] is not on:
        webhooks.change(profile, name, lambda route: {**route, "enabled": on})
    return {"changed": [] if before["enabled"] is on else ["enabled"], **_shown(profile, name, events)}, None if before["enabled"] is on else ""


def _delete(profile, agent, name, session, person) -> tuple[dict, str | None]:
    _required(profile, agent, name)
    # Kept where a removal of an Agent is (removals.py): one ask waits in a session, and naming another thing asks again.
    heard = removals.heard(session, person, f"{profile}/{name}")
    if heard != "yes":
        return {"deleted": False, "webhook": {"name": name},
                "ask": (f"Deleting the webhook {name} of {agent} removes its address and secret for good: a system that still sends to "
                        "it is refused. Nothing is deleted yet. "
                        + ("The Administrator has not answered yet: ask" if heard == "waiting" else "Ask") + " them, and call again for this one only "
                        "after they answer yes in a new message. One is deleted for each yes.")}, None
    webhooks.change(profile, name, lambda _route: None)
    removals.done(session)
    return {"deleted": True, "webhook": {"name": name}}, ""


def _test(profile, agent, name, args) -> tuple[dict, str]:
    before = _required(profile, agent, name)
    if args.get("told") is not True:
        raise Refused(REAL_WORK)
    event = args.get("event")
    if not isinstance(event, dict) or not event:
        raise Refused("Give the event to send, like one the sender would, as an object.")
    # Hermes reads what kind an event is from its own words, as from most senders'.
    if before["events"] and not event.get("event_type") and not event.get("type"):
        event = {**event, "event_type": before["events"][0]}
    status, said = _send(profile, name, json.dumps(event, ensure_ascii=False).encode("utf-8", "replace"))
    happened, words = _happened(status, said, before)
    return {"test": happened, "what_happened": words, "webhook": {"name": name}, "event": event}, "routine_took" if happened == "routine" else happened


def _send(profile: str, name: str, body: bytes) -> tuple[int, dict]:
    """One event through the listener the public address leads to, signed as its sender signs."""
    from hermes_cli.webhook import _test_signature_headers
    route = webhooks.held(profile)[name]
    headers = {"Content-Type": "application/json", "X-Request-ID": f"gtmworks-test-{uuid.uuid4().hex}",
               **_test_signature_headers(route.get("signature"), route.get("secret") or "", body)}
    kind = json.loads(body)
    for header in ("X-GitHub-Event", "X-Gitlab-Event"):
        if header in headers:
            headers[header] = str(kind.get("event_type") or kind.get("type") or "test")
    whose = urllib.parse.quote(profile, safe="")
    request = urllib.request.Request(f"http://{os.environ.get('API_SERVER_HOST') or '127.0.0.1'}:{PORT}/p/{whose}/webhooks/{whose}-{name}",
                                     data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=CALL_TIME) as answered:
            status, text = answered.status, answered.read(65536)
    except urllib.error.HTTPError as answered:
        status, text = answered.code, answered.read(65536)
    except OSError as error:
        raise Refused("The Engine's address for events did not answer, so the test was not sent.") from error
    try:
        said = json.loads(text)
    except ValueError:
        said = {}
    return status, said if isinstance(said, dict) else {}


def _happened(status: int, said: dict, route: dict) -> tuple[str, str]:
    now = said.get("status")
    if status < 300 and (now == "queued" or now == "accepted" and said.get("cron_job")):
        named = (route["routine"] or {}).get("name")
        return "routine", (f"It was taken and handed to the Routine{f' {named}' if named else ''}, which starts within about half a minute, or "
                           "after the run it is in.")
    if status < 300 and now == "accepted":
        return "started", "It was taken and a run of the Agent started with it."
    if status < 300 and now == "ignored":
        return "filtered", ("A filter turned it away: no run started." if said.get("reason") == "filter" else
                            "It is not one of the kinds of event this webhook takes: no run started.")
    if status < 300 and now == "duplicate":
        return "refused", "It was refused as one it already took: nothing started. Change something in the event and test again."
    if status == 403 or not route["enabled"]:
        return "refused", "It was refused: the webhook is switched off."
    if status == 429:
        return "refused", "It was refused: too many events are waiting or came in the last minute. Try again in a minute."
    return "refused", f"It was refused (HTTP {status})."


def _found(profile: str, name: str) -> dict | None:
    return next((one for one in webhooks.settle(profile) if one["name"] == name), None)


def _required(profile: str, agent: str, name: str) -> dict:
    found = _found(profile, name)
    if not found:
        raise Refused(f"{agent} has no webhook named {name}.")
    return found


def _row(profile: str, one: dict, events) -> dict:
    routine = one["routine"]
    return {"name": one["name"], "address": address(events, profile, one["name"]), "enabled": one["enabled"], "power": one["power"],
            "prompt": one["prompt"], "events": one["events"], "filters": one["filters"], "skills": one["skills"],
            "routine": None if not routine or routine["own"] else routine["name"] or "deleted",
            "to_team_chat": bool(routine and routine["to_team_chat"])}


def _shown(profile: str, name: str, events) -> dict:
    return {"webhook": _row(profile, _found(profile, name), events)}


def listed(profile: str, agent: str, events) -> list[dict]:
    return [{"agent": agent, **_row(profile, one, events)} for one in webhooks.settle(profile)]


def _put_in_vercel(profile, agent, name, args, session, person, events) -> tuple[dict, list[tuple[str, str]]]:
    _required(profile, agent, name)
    secret = webhooks.held(profile)[name].get("secret")
    if not isinstance(secret, str) or not secret:
        raise Refused(f"{name} has no secret to send.")
    try:
        return vercel_env.put(args, profile, agent, name, secret, address(events, profile, name), session, person)
    except vercel_env.Refused as error:
        raise Refused(str(error)) from None


def act(args: dict, profile: str, agent: str, session: str, person: str, events=None) -> tuple[dict, list[tuple[str, str]]]:
    """What was asked of one webhook of one Agent. Answers what the tool says and the acts the Activity log keeps, none when
    nothing was done: the kind of each and its words (empty for one that needs none). ``events``: the main Agent's own public
    address."""
    if args.get("action") == "put_in_vercel":
        return _put_in_vercel(profile, agent, _name(args), args, session, person, events)
    said, words = _done(args, profile, agent, session, person, events)
    return said, [] if words is None else [(ACTS[args["action"]], words)]


def _name(args: dict) -> str:
    name = str(args.get("name") or "").strip().lower()
    if not NAME.match(name) or args.get("action") == "make" and routines.secret_like(name):
        raise Refused("Give the webhook a short plain name: small English letters, digits, - and _, 64 at most.")
    return name


def _done(args: dict, profile: str, agent: str, session: str, person: str, events) -> tuple[dict, str | None]:
    action, name = args.get("action"), _name(args)
    try:
        if action == "make":
            return _make(profile, agent, name, args, events)
        if action == "change":
            return _change(profile, agent, name, args, events)
        if action in ("switch_off", "switch_on"):
            return _switch(profile, agent, name, action == "switch_on", events)
        if action == "delete":
            return _delete(profile, agent, name, session, person)
        return _test(profile, agent, name, args)
    except webhooks.Taken:
        raise Refused(f"{agent} has a webhook named {name} already.") from None
    except webhooks.Gone:
        raise Refused(f"{agent} has no webhook named {name}.") from None
    except routines.Refused as error:
        raise Refused(f"The Engine did not make the Routine it needs: {error}.") from error
