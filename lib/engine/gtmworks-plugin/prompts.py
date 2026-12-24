"""A Company knowledge edit reaching the Conversations already open (#1923).

The Engine builds a session's system prompt once, the auto-loaded shared Skills in it (skills.auto_load), and replays the
stored prompt on every later turn, so an edit of the Company knowledge never reaches a session that was open before it.
Hermes has its own way to make continuing sessions rebuild: a profile-wide refresh epoch in the profile's own state.db
(hermes_state_prompt_refresh.py `request_prompt_refresh`, what `hermes sessions refresh-prompts` records), which each
session whose stored prompt predates it adopts once, on its next turn (agent/prompt_refresh.py). The Engine's management
listener has no route to it, so the plugin's route (dashboard/plugin_api.py) records it, through the Engine's own shared
store of each profile's state.db (hermes_state_registry), in every Agent profile of the Engine: the main Agent's
(`co-…`) and each Agent's own (`ag-…`). A profile with no state.db yet has no session to refresh and is left as it is.
Only the profile-wide epoch is recorded: a request that names a session, or anything else, is refused. A profile whose
state.db cannot be written does not keep the others from theirs; the request then fails, naming it, so the person is
told that open Conversations may keep the old text.

``renew`` does the same for gtmworks's own words in the prompt: a Team chat is one session that lives for months, so a
release's new rules reached only chats opened after it. The plugin's load compares its texts with the ones this profile
last loaded, kept in the profile's own plugin data, and records one refresh when they differ.
"""
from __future__ import annotations

import hashlib
import logging
import pathlib
import re

# An Agent's profile, as gtmworks names it (lib/engine/skills.mjs ownProfile).
AGENT = re.compile(r"^(co|ag)-[0-9a-f]{32}$")


logger = logging.getLogger(__name__)
# The digest of gtmworks's own prompt texts this profile's open sessions were last asked to read.
SEEN = "prompt-texts"


def _beside(name: str):
    """A module beside this one: the dashboard and the tests load this file alone, outside the plugin's package."""
    import importlib.util
    import pathlib
    spec = importlib.util.spec_from_file_location(f"gtmworks_plugin_{name}", pathlib.Path(__file__).with_name(f"{name}.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module



def _engine():
    import types
    from hermes_cli import profiles
    store = _beside("engine_store")
    return types.SimpleNamespace(profiles=profiles.list_profiles, acquire=store.acquire, release=store.release)


def refresh(asked=None, *, engine=None) -> list[dict]:
    """One profile-wide refresh epoch recorded in every Agent profile's state.db. Answers each profile with its epoch."""
    if asked not in (None, {}):
        raise ValueError("only a refresh of every Agent profile's sessions is asked, with nothing named")
    engine = engine or _engine()
    done = []
    missed = []
    for profile in engine.profiles():
        name = str(getattr(profile, "name", ""))
        if not AGENT.match(name):
            continue
        path = pathlib.Path(getattr(profile, "path")) / "state.db"
        if not path.is_file():
            continue
        try:
            db = engine.acquire(path)
            try:
                epoch = db.request_prompt_refresh(None)
            finally:
                engine.release(db)
        except Exception:  # noqa: BLE001 - one profile's store must not keep the rest from their refresh
            missed.append(name)
            continue
        done.append({"profile": name, "epoch": epoch})
    if missed:
        raise Unrecorded(missed)
    return done


class Unrecorded(RuntimeError):
    """Some Agent profiles' refresh could not be recorded; the others' was."""


def renew(home, texts, *, engine=None) -> bool:
    """One refresh epoch for this profile's open sessions when gtmworks's prompt texts changed since it last loaded them;
    True when one was recorded. The digest is written after the epoch, so a load that fails is made up by the next one,
    and two processes that load at once cost one extra rebuild at most. It never keeps the plugin from loading."""
    home = pathlib.Path(home)
    if not AGENT.match(home.name):
        return False
    digest = hashlib.sha256("\0".join(texts).encode()).hexdigest()
    seen = home / "plugin-data" / "gtmworks" / SEEN
    try:
        if seen.is_file() and seen.read_text(encoding="utf-8") == digest:
            return False
        store = home / "state.db"
        asked = store.is_file()
        if asked:
            engine = engine or _engine()
            db = engine.acquire(store)
            try:
                db.request_prompt_refresh(None)
            finally:
                engine.release(db)
        seen.parent.mkdir(parents=True, exist_ok=True)
        seen.write_text(digest, encoding="utf-8")
        return asked
    except Exception:  # noqa: BLE001 - the chats keep their old words until the next load; the plugin still loads
        logger.warning("gtmworks: the open chats of %s were not asked to read the new rules", home.name, exc_info=True)
        return False
