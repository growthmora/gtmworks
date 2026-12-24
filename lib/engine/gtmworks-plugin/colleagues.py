"""Who a Card is for, by the name people call the Agent (#4787).

Outside its Team chat an Agent reaches another one by a Card: Hermes brings what became of it back to the chat it was made in
(tools/kanban_tools.py ``_maybe_auto_subscribe``). A Card's ``assignee`` is a profile's name, ``ag-<32 hex>`` here, which
nobody in a chat knows, and the Engine takes any word for it: a Card for "Designer" waited on the board for good, with its
Agent told it was made. So the name is turned into its profile before the Card is made, and a name no Agent has is refused with
the names there are. Every Agent already knows them in its Team chat, where the Engine lists the team.
"""
from __future__ import annotations

TOOL = "kanban_create"
UNKNOWN = ("The Card was not made: {why} Name one of the company's Agents as its assignee: {names}. If none of them does this work, "
           "do it yourself, or say so.")


def _plain(name) -> str:
    return " ".join(str(name or "").split()).lstrip("@").strip().casefold()


def _agents(profiles) -> list[tuple[str, str]]:
    """Every Agent as (the name people call it by, its profile); the main Agent is Lead until it is given another. One gtmworks
    made and has not named yet has no name here: it is an Agent all the same, reached by its profile (#4947)."""
    found = []
    for one in profiles.list_profiles():
        profile, shown = str(getattr(one, "name", "")), " ".join(str(getattr(one, "display_name", "") or "").split())
        if profile.startswith(("co-", "ag-")):
            found.append((shown or ("Lead" if profile.startswith("co-") else ""), profile))
    return found


def assigned(args, profiles) -> dict | None:
    """What a Card's call becomes: `{"assignee": <profile>}` to make it for the Agent named, `{"refused": <why>}`, or None to
    let it go as it is (it names a profile, or no one, which the tool answers itself)."""
    asked = args.get("assignee") if isinstance(args, dict) else None
    if not isinstance(asked, str) or not _plain(asked):
        return None
    name, agents = _plain(asked), _agents(profiles)
    if name in {profile for _, profile in agents}:
        return None if name == asked else {"assignee": name}
    called = [profile for shown, profile in agents if _plain(shown) == name]
    if len(called) == 1:
        return {"assignee": called[0]}
    names = "; ".join(f"{shown} ({profile})" if called else shown for shown, profile in sorted(agents)
                      if shown and (not called or profile in called)) or "there is none yet"
    why = f"more than one Agent is called {asked.strip()[:80]}, so use the name in brackets." if called else f"no Agent here is called {asked.strip()[:80]}."
    return {"refused": UNKNOWN.format(why=why, names=names)}
