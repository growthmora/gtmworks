"""The plugin's own store in a profile (plugins/plugin_storage.py: <profile>/plugin-data/gtmworks/data.db), opened here alone
(#4962). Each module that keeps something there makes its own tables on what `opened` answers.

Hermes switches a new store to WAL as it is first opened, and tries that once: a first opener can make the switch ignore the
busy timeout, so another opener of the same moment is told `database is locked` at once (hermes_cli/sqlite_util.py `open_db`,
whose `wal_lock_retries` `plugin_db` does not pass on). So an opening that answers it is made again for as long as Hermes has a
locked store waited for. A store that is in WAL already never answers it here."""
from __future__ import annotations

import sqlite3
import time

NAME = "gtmworks"
# Hermes's own busy timeout, and how long to wait between two tries.
WAIT_SECONDS = 5.0
PAUSE_SECONDS = 0.01


def opened() -> sqlite3.Connection:
    """The store of the profile whose scope is entered; its caller closes it."""
    from plugins.plugin_storage import plugin_db
    until = time.monotonic() + WAIT_SECONDS
    while True:
        try:
            return plugin_db(NAME)
        except sqlite3.OperationalError as error:
            if str(error).lower() != "database is locked" or time.monotonic() >= until:
                raise
        time.sleep(PAUSE_SECONDS)
