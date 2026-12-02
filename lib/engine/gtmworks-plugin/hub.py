"""The Engine's skills hub for one profile, where its own routes stop (#1259, docs/engine-probes/skills-hub.md).

The Engine's dashboard searches the hub, reads and scans a hub Skill, installs one, uninstalls one, and updates every hub
Skill of a profile at once (hermes_cli/web_routers/skills.py). It has no route that says which of a profile's hub Skills
has an update, nor one that takes the update of one Skill alone. The plugin adds both, with the Engine's own code:

- `listed(target)`: each hub Skill the profile holds, as its own lock file (`skills/.hub/lock.json`) records it, with
  what `hermes skills check` answers of it (tools.skills_hub_install.check_for_skill_updates: `up_to_date`,
  `update_available`, `unavailable`, `orphaned` or `invalid_install`) and whether its folder was changed since it was
  installed (hermes_cli.skills_hub._has_local_edits), which `hermes skills update` keeps unless forced;
- `update(target, name, force)`: `hermes -p <target> skills update <name> [--force]`, spawned as the dashboard spawns its
  own hub actions (hermes_cli.web_routers._common.spawn_profile_action, under the per-Skill name
  hermes_cli.web_server_profiles._hub_action_name gives it), so its end is read from the Engine's own action status route
  (GET /api/actions/<name>/status).

Both read the profile under the dashboard's await-safe profile scope (hermes_cli.web_server_profiles._config_profile_scope),
where the hub's paths resolve to that profile's home. Only a Company's or an Agent's profile, or a Company's shared space,
is asked. A check fetches from the hub's sources and may take as long as they do."""
from __future__ import annotations

import re

# A Company's main Agent, an Agent, or a Company's shared space.
TARGET = re.compile(r"^(co|ag|cs)-[0-9a-f]{32}$")
# A Skill's name as the hub's lock file keys it.
NAME = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")


class Unknown(Exception):
    """The profile holds no hub Skill by that name."""


def _engine():
    """The Engine's own hub code, as its dashboard and its `hermes skills` command use it."""
    import types
    from hermes_cli.skills_hub import _has_local_edits
    from hermes_cli.web_routers._common import spawn_profile_action
    from hermes_cli.web_server_profiles import _config_profile_scope, _hub_action_name
    from tools.skills_hub import HubLockFile
    from tools.skills_hub_install import check_for_skill_updates
    return types.SimpleNamespace(scope=_config_profile_scope, lock=HubLockFile, check=check_for_skill_updates,
                                 edited=_has_local_edits, spawn=spawn_profile_action, action=_hub_action_name)


def _target(target: str) -> str:
    if not isinstance(target, str) or not TARGET.match(target):
        raise ValueError("target must be a Company's or an Agent's profile, or a Company's shared space")
    return target


def listed(target: str, check: bool = True, *, hub=None) -> list:
    """Each hub Skill of the profile, with whether it was changed where it is installed and, when `check`, its update
    status (`unchecked` without it: the lock file alone is read, and nothing reaches out of the Engine)."""
    hub = hub or _engine()
    with hub.scope(_target(target)):
        installed = {entry.get("name"): entry for entry in hub.lock().list_installed()}
        checked = {row.get("name"): row for row in hub.check()} if check else {}
        rows = []
        for name, entry in installed.items():
            if not isinstance(name, str):
                continue
            row = checked.get(name) or {}
            rows.append({"name": name, "identifier": entry.get("identifier") or "", "source": entry.get("source") or "",
                         "trust_level": entry.get("trust_level") or "community",
                         "status": (row.get("status") or "unavailable") if check else "unchecked", "edited": bool(hub.edited(entry))})
        return rows


def update(target: str, name: str, force: bool = False, *, hub=None) -> dict:
    """The update of one hub Skill of the profile, started. Answers the Engine's action name to read its end by."""
    hub = hub or _engine()
    if not isinstance(name, str) or not NAME.match(name):
        raise ValueError("name must be a Skill's name")
    with hub.scope(_target(target)):
        if not hub.lock().get_installed(name):
            raise Unknown(name)
    argv = ["skills", "update", name] + (["--force"] if force else [])
    return hub.spawn(target, argv, hub.action("update", name), log_msg="Failed to spawn skills update",
                     prefix="Failed to update skill")
