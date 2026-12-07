"""A Company knowledge edit reaching the Conversations already open (#1923).

The Engine builds a session's system prompt once, the auto-loaded shared Skills in it (skills.auto_load), and replays the
stored prompt on every later turn, so an edit of the Company knowledge never reaches a session that was open before it.
Hermes has its own way to make continuing sessions rebuild: a profile-wide refresh epoch in the profile's own state.db
(hermes_state_prompt_refresh.py `request_prompt_refresh`, what `hermes sessions refresh-prompts` records), which each
session whose stored prompt predates it adopts once, on its next turn (agent/prompt_refresh.py). The Engine's management
listener has no route to it, so the plugin's route (dashboard/plugin_api.py) records it, through the Engine's own shared
store of each profile's state.db (hermes_state_registry), in every Agent profile of the Engine: the main Agent's
(`co-…`) and each Agent's own (`ag-…`). A profile with no state.db yet has no session to refresh and is left as it is.
Only the profile-wide epoch is recorded: a request that names a session, or anything else, is refused.
"""
from __future__ import annotations

import pathlib
import re

# An Agent's profile, as gtmworks names it (lib/engine/skills.mjs ownProfile).
AGENT = re.compile(r"^(co|ag)-[0-9a-f]{32}$")


def _engine():
    import types
    from hermes_cli import profiles
    import hermes_state_registry
    return types.SimpleNamespace(profiles=profiles.list_profiles, acquire=hermes_state_registry.acquire,
                                 release=hermes_state_registry.release)


def refresh(asked=None, *, engine=None) -> list[dict]:
    """One profile-wide refresh epoch recorded in every Agent profile's state.db. Answers each profile with its epoch."""
    if asked not in (None, {}):
        raise ValueError("only a refresh of every Agent profile's sessions is asked, with nothing named")
    engine = engine or _engine()
    done = []
    for profile in engine.profiles():
        name = str(getattr(profile, "name", ""))
        if not AGENT.match(name):
            continue
        path = pathlib.Path(getattr(profile, "path")) / "state.db"
        if not path.is_file():
            continue
        db = engine.acquire(path)
        try:
            epoch = db.request_prompt_refresh(None)
        finally:
            engine.release(db)
        done.append({"profile": name, "epoch": epoch})
    return done
