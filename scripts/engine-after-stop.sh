#!/bin/sh
# What an Engine finds of the processes before it, put right before any of its own starts, at every start.
#
# - Its files are its own user's again. A command run in the container as root leaves files the Engine cannot write, and
#   Hermes's own setup hook gives back only some of its folders: a sign-in folder of root's made every new App sign-in
#   answer "The engine didn't answer. Try again in a minute." What the template mounts for it stays root's.
# - No chat waits for a process that is gone. A turn holds a lease on its session for five minutes at a time
#   (session_turn_leases, agent/turn_facade_lease.py), and a compaction one of its own (compression_locks). A power cut, or
#   a stop that ended in a kill, leaves both, and Hermes cannot tell that their holder is dead: it asks only about a process
#   of its own container, and a container that starts again is another one (hermes_state_pidns.py). So the next message in
#   that chat read "Thinking…" for up to five minutes. No other process than this container's ever opens these files, so at
#   its start every lease is a dead one's. Each is made to have ended, which Hermes itself then takes over from.
#
# Nothing here is needed for the Engine to start, so nothing here fails its start.
set -u
home=/opt/data
find "$home" -xdev \( -path "$home/screen-driver" -o -path "$home/dashboard-themes" -o -path "$home/work" \) -prune \
  -o \( ! -user hermes -o ! -group hermes \) -exec chown -h hermes:hermes {} + 2> /dev/null \
  || echo '[gtmworks] Not every file of the Engine could be given back to its user.' >&2
HOME=$home /command/s6-setuidgid hermes /opt/hermes/.venv/bin/python - "$home" <<'PY' || echo '[gtmworks] The leases of processes that are gone were not ended.' >&2
import sqlite3, sys
from pathlib import Path

home = Path(sys.argv[1])
for store in [home / "state.db", *sorted(home.glob("profiles/*/state.db"))]:
    if not store.is_file():
        continue
    try:
        with sqlite3.connect(f"{store.as_uri()}?mode=rw", uri=True, timeout=5) as rows:
            for table in ("session_turn_leases", "compression_locks"):
                if rows.execute("select 1 from sqlite_master where type='table' and name=?", (table,)).fetchone():
                    ended = rows.execute(f"update {table} set expires_at=0 where expires_at>0").rowcount
                    if ended:
                        print(f"[gtmworks] {store.parent.name}: {ended} of {table} held by a process that is gone")
    except sqlite3.Error as error:
        print(f"[gtmworks] {store}: {error}", file=sys.stderr)
PY
exit 0
