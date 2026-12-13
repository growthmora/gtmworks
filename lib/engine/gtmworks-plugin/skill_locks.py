"""How far a profile's Skill locks got, as the Engine itself records them (#2983).

The Engine keeps a profile's Skill locks in the profile's own `skills/.usage.json` (tools/skill_usage.py): `set_locked`
writes `"locked": true` or `"locked": false` under the Skill's name, and a record the Engine made for any other reason (a
use counted, a Skill created) carries no `locked` key (`_empty_record`). So the record already tells three things apart:
a Skill locked, a Skill whose lock someone took off (the dashboard's lock route writes `false`, ADR 0040), and a Skill
never locked there. Its lock route and Skills list say only locked or not, which reads an unlock and a lock that never
landed the same way, so a shared Skill's lock that stopped part way could never be finished (lib/shared-skills.mjs).

`recorded(target)` answers, for each Skill whose record carries the key, whether it is locked: a name left out was never
locked there. It reads the file strictly, as the Engine's own write guard does (`is_locked`): a sidecar that cannot be
parsed raises instead of reading as "never locked", so no lock a person took off is put back over a broken file. It reads
under the dashboard's await-safe profile scope (hermes_cli.web_server_profiles._config_profile_scope), as hub.py does,
where the Engine's paths resolve to that profile's home; an unknown profile is the scope's own 404. Only a Company's or an
Agent's profile, or a Company's shared space, is asked."""
from __future__ import annotations

import json
import re

# A Company's main Agent, an Agent, or a Company's shared space.
TARGET = re.compile(r"^(co|ag|cs)-[0-9a-f]{32}$")


class Unreadable(Exception):
    """The profile's lock record is there but cannot be read as the Engine writes it."""


def _engine():
    """The Engine's own profile scope and the path of its lock record, read under that scope."""
    import types
    from hermes_cli.web_server_profiles import _config_profile_scope
    from tools.skill_usage import _usage_file
    return types.SimpleNamespace(scope=_config_profile_scope, file=_usage_file)


def recorded(target: str, *, engine=None) -> dict:
    """{name: locked} for each Skill of the profile whose lock record has the `locked` key."""
    if not isinstance(target, str) or not TARGET.match(target):
        raise ValueError("target must be a Company's or an Agent's profile, or a Company's shared space")
    engine = engine or _engine()
    with engine.scope(target):
        path = engine.file()
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as error:
            raise Unreadable(str(error)) from None
    if not isinstance(data, dict):
        raise Unreadable("the profile's lock record is not a map")
    return {str(name): bool(row["locked"]) for name, row in data.items() if isinstance(row, dict) and "locked" in row}
