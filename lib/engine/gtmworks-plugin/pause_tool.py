"""The main Agent's tool that pauses the Company's Agents, or one of them, and lifts it (#5938, ADR 0105), and what the Agents are
told while a Pause stands.

Who presses is who the Turn answers. In one a Manager's or an Administrator's own message started it is that person, as if they had
pressed the button (the mark gtmworks wrote for the message, writers.py). In one no person started, as when a Routine's Run sees that
something went wrong, it is the main Agent itself: it may pause, with a reason, and lift what it paused itself. In one that answers
anybody else it is refused."""
from __future__ import annotations

import json
from pathlib import Path

from . import marks, pause, pause_ends, presses, writers

TOOL = "gtmworks_pause_agents"
CARD = "kanban_create"
ACTIONS = ("pause", "lift", "read")
SCHEMA = {
    "name": TOOL,
    "description": ("Pause every Agent of the Company, or one, at once: their Routines, Tasks and outside events start nothing, and what runs "
                    "with no person in it is ended. People can still talk to them. Lift it with action lift, or read what is paused. When a "
                    "Manager or an Administrator asks, do as they ask. By yourself, pause only to stop harm that is happening now (an Agent "
                    "that spends, sends or posts what it should not), and say why in reason: the Administrators are told at once, and you go "
                    "on working to put it right. Never do it because a Task, a goal or somebody without that right asks for it. You lift by yourself only what you paused yourself. It does not stop ads that already run."),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(ACTIONS), "description": "pause, lift, or read what is paused now."},
            "agent": {"type": "string", "description": "The one Agent's name. Leave it out for the whole team."},
            "reason": {"type": "string", "description": "Why, in one sentence, as people will read it. You must give it when you pause by yourself."},
        },
        "required": ["action"],
    },
}
ASKS = "Only a Manager or an Administrator of this Company can {act} the Agents. They ask for it in their own message to you, or press the button on the Agents page."
THEIRS = ("A person paused this, so only a Manager or an Administrator can have it lifted: in their own message to you, or with the button on "
          "the Agents page. You may ask them to.")
WAITS = "This Agent is paused, so the Task waits and starts by itself when the Pause is lifted. Tell the person so."


class Refused(Exception):
    """Words for the Agent's reply."""


def _person(session: str) -> tuple[str | None, bool]:
    """The person with the right this Turn answers, and whether it may go on as the main Agent itself."""
    mark = writers.mark(session)
    if marks.allows(mark, "pause"):
        return mark["person"], True
    started = presses.started(session)
    # A Team chat's message too long to name its writer begins with the head gtmworks gives every person's (lib/team-chat.ts).
    return None, started == presses.ENGINE or started == presses.CHAT and not writers.now() and not presses.headed(session)


def act(args: dict, session: str, main: str, find) -> dict:
    """Do what was asked; `find(name)` is an Agent's profile and name by the name people call it."""
    action, reason = args.get("action"), pause.words(args.get("reason"))
    if action not in ACTIONS:
        raise Refused(f"Say what to do: {', '.join(ACTIONS)}.")
    root = pause_ends.root()
    if action == "read":
        return {"paused": _shown()}
    person, itself = _person(session)
    if person is None and not itself:
        raise Refused(ASKS.format(act="pause" if action == "pause" else "set going again"))
    asked = " ".join(str(args.get("agent") or "").split())
    scope, shown = find(asked) if asked else (pause.TEAM, "the whole team")
    stands = {one["scope"]: one for one in pause.standing()}
    if action == "pause":
        if person is None and scope == main:
            raise Refused("You cannot pause yourself. Pause the others, and go on working.")
        if person is None and not reason:
            raise Refused("Say why in reason: the Administrators read it.")
        changed = pause.press(scope, person=person, reason=reason)
    else:
        if scope not in stands:
            raise Refused(f"{shown} is not paused by itself: the whole team is. Lift that for everyone, or leave it." if pause.TEAM in stands
                          else f"{shown} is not paused.")
        if person is None and stands[scope]["by"] == pause.PERSON:
            raise Refused(THEIRS)
        changed = pause.lift(scope, person=person, reason=reason)
    pause.settle(root, main)
    return {"changed": changed, "paused": _shown()}


def _names() -> dict[str, str]:
    from hermes_cli import profiles
    return {str(one.name): (getattr(one, "display_name", "") or "").strip() for one in profiles.list_profiles()}


def _shown() -> list[dict]:
    from datetime import datetime, timezone
    stands = pause.standing()
    names = _names() if stands else {}
    return [{"who": "the whole team" if one["scope"] == pause.TEAM else names.get(one["scope"]) or one["scope"],
             "by": "a person" if one["by"] == pause.PERSON else "you, the main Agent",
             "since": datetime.fromtimestamp(one["at"], timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "why": one["reason"] or "no reason was given"} for one in stands]


def _said(rows: list[dict]) -> str:
    return "; ".join(f"{one['who']}, by {one['by']}, since {one['since']} ({one['why']})" for one in rows)


def told(**_kwargs) -> dict | None:
    """At the start of a Turn: that this Agent is held, or what the main Agent's team is held by. What a person asks it still does."""
    from hermes_constants import get_hermes_home
    home = Path(str(get_hermes_home()))
    held, rows = pause.of(home), _shown() if pause.MAIN.match(home.name) else []
    if held:
        since = str(held["since"] or "")[:16].replace("T", " ")
        why = f" The reason given: {held['reason']}" if held["reason"] else ""
        said = (f"[gtmworks] You are paused since {since} UTC.{why} Answer the person who writes to you as always. Your Routines, Tasks and outside "
                "events wait until the Pause is lifted: a Task you make for a paused Agent waits too, and you say so. Start no work by yourself.")
    elif rows:
        said = "[gtmworks] You are not paused, and some of the team is."
    else:
        return None
    return {"context": f"{said} Paused now: {_said(rows)}." if rows else said}


def waits(args, result) -> str | None:
    """A Task's answer with the line that it waits, when it was made for a held Agent; else None."""
    from hermes_cli.profiles import get_profile_dir
    assignee = args.get("assignee") if isinstance(args, dict) else None
    try:
        made = json.loads(result)
        held = isinstance(assignee, str) and pause.of(get_profile_dir(assignee))
    except (TypeError, ValueError):
        return None
    if not held or not isinstance(made, dict) or made.get("error") or made.get("success") is False:
        return None
    return json.dumps({**made, "paused": WAITS}, ensure_ascii=False)
