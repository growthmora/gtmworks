"""An Agent renamed from its page in Settings (#1569).

Hermes keeps a profile's name to show apart from its id (hermes_cli.profiles.set_profile_display_name, "a
presentation-only display name"), and gtmworks maps an Agent by that id, so a rename writes the name to show and never
touches the id. The Engine's management listener has no route that writes it for a named profile, so gtmworks asks
through the plugin's route (dashboard/plugin_api.py, POST /agent-names), which calls Hermes's own function in the
Engine's process, the way the make tool names the profile it makes (__init__.py make_agent).

The name is checked as the make tool checks it: trimmed, 1 to NAME_LIMIT characters, never one that looks like a secret.
Whether another Agent of the Company has it is gtmworks's database's to say (check_agent_name): an Engine may hold other
Companies' profiles, whose names are no reason to refuse. It leans on hermes_cli.profiles' list_profiles
and set_profile_display_name, which the plugin-tool probe checks on the pinned Engine."""
from __future__ import annotations

import importlib.util
import pathlib
import re
import threading

# The Engine keeps a display name of 64 characters at most (hermes_cli.profiles.set_profile_display_name).
NAME_LIMIT = 64
# A profile an Agent has: the Company's own (co-<company id>) or an Agent's own (ag-<agent id>), lib/agent-toolsets.mjs.
PROFILE = re.compile(r"^(co|ag)-[0-9a-f]{32}$")
# The route runs in a thread of its own, and Settings' rename and the install's pass over Agents may meet (#2391): the read
# of the name, the decision and the write are one step, so the pass never writes a name it read before a person's rename.
_LOCK = threading.Lock()


class Invalid(ValueError):
    """The name is empty, too long, or looks like a secret; `code` says which."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class Unknown(Exception):
    """The Engine holds no such profile."""


# The secret check the Routine tool uses (routines.py), loaded by its path: the dashboard imports this file on its own,
# outside the plugin's package.
_spec = importlib.util.spec_from_file_location("gtmworks_plugin_names_secrets", pathlib.Path(__file__).with_name("routines.py"))
_routines = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_routines)
_secret_like = _routines.secret_like


def clean(name) -> str:
    """The name as it is kept, or Invalid."""
    kept = str(name or "").strip()
    if not kept:
        raise Invalid("empty", "Give the Agent a name.")
    if len(kept) > NAME_LIMIT:
        raise Invalid("tooLong", f"The name is longer than {NAME_LIMIT} characters.")
    if _secret_like(kept):
        raise Invalid("secret", "The name looks like a key or a password.")
    return kept


def rename(target: str, name, only_if_empty: bool = False) -> dict:
    """The profile's name to show changed to `name`; its id is kept. Answers the name it showed before and the new one.

    With `only_if_empty`, a profile that shows a name already is left as it is: an install's pass over Agents writes a
    name gtmworks made the profile without (#2391), and never changes one a person gave."""
    if not isinstance(target, str) or not PROFILE.match(target):
        raise Invalid("profile", "Not an Agent's profile.")
    kept = clean(name)
    from hermes_cli import profiles
    with _LOCK:
        held = next((profile for profile in profiles.list_profiles() if str(getattr(profile, "name", "")) == target), None)
        if held is None:
            raise Unknown(target)
        old = (getattr(held, "display_name", "") or "").strip()
        if old != kept and not (only_if_empty and old):
            profiles.set_profile_display_name(target, kept)
    return {"profile": target, "old": old or None, "name": kept}
