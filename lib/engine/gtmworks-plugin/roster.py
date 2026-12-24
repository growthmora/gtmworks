"""What each page's sidebar shows of many Agents, in one answer each (#4510): their Abouts, and their projects.

An About is the profile's description. ``GET /api/profiles`` answers it for every profile the Engine has, with each one's
model, gateway, command alias and Skills, which no page reads. Projects are the chat socket's ``projects.list``, a call for
each Agent. Both were asked on each page a person opened.

It leans on ``hermes_cli.profiles`` ``read_profile_meta`` (what the profile list itself reads, kept by the Engine until the
file changes), ``get_profile_dir`` and ``profile_exists``, and on ``hermes_cli.projects_db`` ``connect_closing``,
``list_projects`` and ``get_active_id``, the three ``projects.list`` is made of (tui_gateway/methods_projects.py
``_projects_payload``). A profile the Engine does not have is left out, and so is one whose projects cannot be read:
gtmworks asks for that one as before.
"""
from __future__ import annotations

import sqlite3

# The most profiles one read names; gtmworks asks for more in several.
MOST = 100


def _homes(profiles):
    from hermes_cli.profiles import get_profile_dir, profile_exists
    return {name: get_profile_dir(name) for name in dict.fromkeys(profiles) if profile_exists(name)}


def abouts(profiles) -> dict:
    from hermes_cli.profiles import read_profile_meta
    return {name: read_profile_meta(home)["description"] for name, home in _homes(profiles).items()}


def projects(profiles) -> dict:
    from hermes_cli import projects_db
    told = {}
    for name, home in _homes(profiles).items():
        store = home / "projects.db"
        # A profile that never had a project has no store, and a read makes none.
        if not store.exists():
            told[name] = {"projects": [], "active_id": None}
            continue
        try:
            with projects_db.connect_closing(store) as conn:
                told[name] = {"projects": [one.to_dict() for one in projects_db.list_projects(conn, include_archived=True)],
                              "active_id": projects_db.get_active_id(conn)}
        except (sqlite3.Error, OSError):
            continue
    return told
