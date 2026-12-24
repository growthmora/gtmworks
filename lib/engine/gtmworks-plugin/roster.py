"""What each page's sidebar shows of many Agents, in one answer each (#4510): their Abouts, and their projects.

An About is the profile's description. ``GET /api/profiles`` answers it for every profile the Engine has, with each one's
model, gateway, command alias and Skills, which no page reads. Projects are the chat socket's ``projects.list``, a call for
each Agent. Both were asked on each page a person opened.

It leans on ``hermes_cli.profiles`` ``read_profile_meta`` (what the profile list itself reads, kept by the Engine until the
file changes), ``get_profile_dir`` and ``profile_exists``, and on ``hermes_cli.projects_db`` ``connect_closing``,
``list_projects`` and ``get_active_id``, the three ``projects.list`` is made of (tui_gateway/methods_projects.py
``_projects_payload``). A profile the Engine does not have is left out, and so is one whose projects cannot be read:
gtmworks asks for that one as before.

A profile's projects are kept while its store's file, and its write-ahead log's, are the ones they were read from: every
read looks at both, so a project made, renamed or deleted a moment ago is read, by whichever process wrote it.
"""
from __future__ import annotations

import sqlite3

# The most profiles one read names; gtmworks asks for more in several.
MOST = 100
# What each profile's store told last, with what its files were just before that read.
_KEPT: dict[str, tuple[tuple, dict]] = {}


def _homes(profiles):
    from hermes_cli.profiles import get_profile_dir, profile_exists
    return {name: get_profile_dir(name) for name in dict.fromkeys(profiles) if profile_exists(name)}


def abouts(profiles) -> dict:
    from hermes_cli.profiles import read_profile_meta
    return {name: read_profile_meta(home)["description"] for name, home in _homes(profiles).items()}


def _files(store) -> tuple:
    marks = []
    for file in (store, store.with_name(store.name + "-wal")):
        try:
            at = file.stat()
            marks.append((at.st_ino, at.st_mtime_ns, at.st_size))
        except FileNotFoundError:
            marks.append(None)
    return tuple(marks)


def projects(profiles) -> dict:
    from hermes_cli import projects_db
    told = {}
    for name, home in _homes(profiles).items():
        store = home / "projects.db"
        # A profile that never had a project has no store, and a read makes none.
        files = _files(store)
        if files[0] is None:
            told[name] = {"projects": [], "active_id": None}
            continue
        kept = _KEPT.get(str(store))
        if kept and kept[0] == files:
            told[name] = kept[1]
            continue
        try:
            with projects_db.connect_closing(store) as conn:
                told[name] = {"projects": [one.to_dict() for one in projects_db.list_projects(conn, include_archived=True)],
                              "active_id": projects_db.get_active_id(conn)}
        except (sqlite3.Error, OSError):
            continue
        _KEPT[str(store)] = (files, told[name])
    return told
