"""What says a profile's settings were written: the marks of the files the Engine works a settings read out from (#4510).

A profile's settings and variables are made from its own config.yaml and .env, and from the managed ones, which hold every
profile's (hermes_cli/config.py load_config, hermes_cli/managed_scope.py); what a tool can use, from its accounts too, its own
auth.json or the root's (hermes_cli/auth.py read_credential_pool). The accounts are apart as the Engine writes them while the
Agents work, and every profile's settings would be worked out again for it.

A file is marked as the Engine's own config cache marks it (utils.py file_signature): its times, its size and its inode. One
written within the last RACY seconds has no mark yet, as two writes in one tick of the file system's clock look the same
(utils.py RACY_MTIME_WINDOW_NS): nothing read then is held."""
from __future__ import annotations

import os
import time

SETTINGS = ("config.yaml", ".env")
ACCOUNTS = "auth.json"
RACY = 2.0


def mark(paths, now=None):
    """The mark of these files, or None while one of them is too new to tell its next write from this one."""
    now = time.time() if now is None else now
    marks = []
    for path in paths:
        try:
            at = os.stat(path)
        except FileNotFoundError:
            marks.append(None)
            continue
        if now - at.st_mtime < RACY:
            return None
        marks.append((at.st_mtime_ns, at.st_size, at.st_ino, at.st_ctime_ns))
    return tuple(marks)


def files(route, home, root, managed):
    """The files a route's answer for the profile at `home` is made from."""
    homes = [home, root, *([managed] if managed else [])]
    return [os.path.join(at, name) for at in homes for name in (*SETTINGS, *([ACCOUNTS] if "/toolsets/" in route else []))]


def of(profile, route):
    """The mark of a route's answer for `profile`; None for one the Engine does not hold."""
    from hermes_cli.managed_scope import get_managed_dir
    from hermes_cli.profiles import get_profile_dir
    home = get_profile_dir(profile)
    return mark(files(route, home, get_profile_dir("default"), get_managed_dir())) if home.is_dir() else None
