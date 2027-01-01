"""A Pause of a Company's Agents, or of one of them (#5938, ADR 0105): who holds them, and Hermes's own stop where it holds.

Hermes has the stop: a file named ESTOP in a profile's home (agent/estop.py), which its scheduler, its gateway's turns and its
heartbeats read before they start anything. So a Pause is that file in each profile it holds, written with Hermes's own fields and
one of ours beside them (`MARK`), and it stands while gtmworks is down. It is never written in the Engine's root: that one would
hold every Company of the Engine.

What Hermes's file cannot say is kept in the main Agent's own store: whether the whole team or one Agent was paused, by a person
or by the main Agent, and why. `settle` makes the files follow it, so an Agent made while the team is paused is held too, and an
Agent paused alone stays so when the team's Pause is lifted.

- Pressed by a person, the team's Pause holds the main Agent too. Pressed by the main Agent it holds everyone else: it goes on
  working, to put right what it paused for.
- What a person paused, the main Agent lifts only in a Turn a Manager or an Administrator started (pause_tool.py).

What runs when a Pause is pressed is ended by pause_ends.py. Each press and each lift is one line of `said`, which gtmworks
writes into the Activity log once (lib/agent-pauses.mjs). docs/engine-probes/agents-pause.md asks the pinned Engine all of it."""
from __future__ import annotations

import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

logger = logging.getLogger(__name__)

TEAM = "team"
PERSON, AGENT = "person", "agent"
MAIN = re.compile(r"^co-([0-9a-f]{32})$")
MEMBER = re.compile(r"^ag-[0-9a-f]{32}$")
# The Company whose shared Skills an Agent's profile reads, which is the one it belongs to.
SPACE = re.compile(r"cs-([0-9a-f]{32})(?=/)")
# Our field in Hermes's file. A file without it is not ours: it is neither changed nor taken away while nothing of ours holds.
FILE, MARK = "ESTOP", "gtmworks"
REASON_MOST = 300
KEEP = 1000


class Unknown(ValueError):
    """What is to be paused is not of this team."""


def _db():
    from . import store
    db = store.opened()
    db.execute("CREATE TABLE IF NOT EXISTS pauses (scope TEXT PRIMARY KEY, id TEXT NOT NULL, by TEXT NOT NULL, person TEXT, "
               "reason TEXT NOT NULL, at REAL NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS pause_lines (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, act TEXT NOT NULL, "
               "scope TEXT NOT NULL, pause TEXT NOT NULL, by TEXT NOT NULL, person TEXT, reason TEXT NOT NULL, at REAL NOT NULL)")
    return db


def _one(row) -> dict:
    return dict(zip(("scope", "id", "by", "person", "reason", "at"), row))


def standing() -> list[dict]:
    """The Pauses of this main Agent's team that stand, the team's own first."""
    db = _db()
    try:
        rows = db.execute("SELECT scope, id, by, person, reason, at FROM pauses ORDER BY scope <> ?, at", (TEAM,)).fetchall()
    finally:
        db.close()
    return [_one(row) for row in rows]


def said(after: int = 0, limit: int = 200) -> list[dict]:
    """Each press and each lift after one of them, oldest first."""
    db = _db()
    try:
        rows = db.execute("SELECT seq, id, act, scope, pause, by, person, reason, at FROM pause_lines WHERE seq > ? ORDER BY seq LIMIT ?",
                          (max(0, int(after)), max(1, min(int(limit), 500)))).fetchall()
    finally:
        db.close()
    return [dict(zip(("seq", "id", "act", "scope", "pause", "by", "person", "reason", "at"), row)) for row in rows]


def last() -> int:
    db = _db()
    try:
        return db.execute("SELECT COALESCE(MAX(seq), 0) FROM pause_lines").fetchone()[0]
    finally:
        db.close()


def words(reason) -> str:
    return " ".join(str(reason or "").split())[:REASON_MOST]


def _say(db, act: str, scope: str, pause: str, by: str, person, reason: str, at: float) -> None:
    db.execute("INSERT INTO pause_lines (id, act, scope, pause, by, person, reason, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
               (uuid.uuid4().hex, act, scope, pause, by, person, reason, at))
    db.execute("DELETE FROM pause_lines WHERE seq <= (SELECT MAX(seq) FROM pause_lines) - ?", (KEEP,))


def press(scope: str, *, person: str | None = None, reason="") -> bool:
    """Pause the team or one Agent of it, for a person or, with none, for the main Agent itself; False when it stood already. A
    person's press takes the place of the main Agent's own, which it could otherwise lift."""
    by, why, at = PERSON if person else AGENT, words(reason), time.time()
    db = _db()
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT by FROM pauses WHERE scope = ?", (scope,)).fetchone()
            if row and (row[0] == PERSON or by == AGENT):
                return False
            pause = uuid.uuid4().hex
            db.execute("INSERT OR REPLACE INTO pauses VALUES (?, ?, ?, ?, ?, ?)", (scope, pause, by, person, why, at))
            _say(db, "pause", scope, pause, by, person, why, at)
    finally:
        db.close()
    return True


def lift(scope: str, *, person: str | None = None, reason="") -> bool:
    """Lift one Pause; False when it did not stand. Who may is the caller's to check."""
    db = _db()
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT id FROM pauses WHERE scope = ?", (scope,)).fetchone()
            if not row:
                return False
            db.execute("DELETE FROM pauses WHERE scope = ?", (scope,))
            _say(db, "lift", scope, row[0], PERSON if person else AGENT, person, words(reason), time.time())
    finally:
        db.close()
    return True


# Hermes's file in each profile.


_read: dict[Path, tuple] = {}


def _space(home: Path) -> str | None:
    """The Company an Agent's profile belongs to, read again only when its settings changed."""
    path = home / "config.yaml"
    try:
        stat = path.stat()
    except OSError:
        return None
    seen = (stat.st_mtime_ns, stat.st_size)
    if _read.get(path, (None,))[0] != seen:
        try:
            found = SPACE.search(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        _read[path] = (seen, found.group(1) if found else None)
    return _read[path][1]


def team(root: Path, main: str) -> list[str]:
    """The Agents of this main Agent's Company. One whose settings name no Company is of the Engine's only one, and of none when
    the Engine serves several."""
    company = MAIN.match(main).group(1)
    names = sorted(one.name for one in root.iterdir() if one.is_dir())
    alone = [name for name in names if MAIN.match(name)] == [main]
    members = []
    for name in names:
        if MEMBER.match(name):
            space = _space(root / name)
            if space == company or space is None and alone:
                members.append(name)
    return members


def of(home) -> dict | None:
    """The Pause of ours that holds a profile, by the file in its home."""
    try:
        held = json.loads((Path(home) / FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    mark = held.get(MARK) if isinstance(held, dict) else None
    return {**mark, "reason": held.get("reason") or "", "since": held.get("engaged_at")} if isinstance(mark, dict) else None


def _write(home: Path, pause: dict) -> None:
    body = {"engaged_at": datetime.fromtimestamp(pause["at"], timezone.utc).isoformat(), "reason": pause["reason"] or None,
            MARK: {"id": pause["id"], "scope": pause["scope"], "by": pause["by"], "at": pause["at"]}}
    fresh = home / f".{FILE}.{uuid.uuid4().hex}"
    try:
        fresh.write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")
        os.replace(fresh, home / FILE)
    finally:
        fresh.unlink(missing_ok=True)


def _stands(db) -> dict[str, dict]:
    return {row[0]: _one(row) for row in db.execute("SELECT scope, id, by, person, reason, at FROM pauses").fetchall()}


def _follow(root: Path, main: str, members: list[str], stands: dict[str, dict], write: bool) -> tuple[dict[str, dict], bool]:
    """Each profile held, with the Pause that holds it, and whether every file says so; with `write`, made so."""
    held, same = {}, True
    whole = stands.get(TEAM)
    for name in (main, *members):
        home = root / name
        pause = stands.get(name) or (None if whole and name == main and whole["by"] == AGENT else whole)
        now = of(home)
        if pause:
            held[name] = pause
        if (pause or {}).get("id") == (now or {}).get("id"):
            continue
        same = False
        if write and pause:
            _write(home, pause)
        elif write:
            (home / FILE).unlink(missing_ok=True)
    return held, same


def settle(root: Path, main: str) -> dict[str, dict]:
    """Hermes's file made to follow what stands, inside the main Agent's scope; each profile held, with the Pause that holds it."""
    db = _db()
    try:
        stands = _stands(db)
        members = team(root, main)
        gone = [scope for scope in stands if scope not in (TEAM, main, *members) and not (root / scope).exists()]
        held, same = _follow(root, main, members, stands, False)
        if same and not gone:
            return held
        # Written by one process at a time: a press and the watch beside it never leave what the other just took away.
        with db:
            db.execute("BEGIN IMMEDIATE")
            # Its Agent was removed since.
            db.executemany("DELETE FROM pauses WHERE scope = ?", [(scope,) for scope in gone])
            return _follow(root, main, members, _stands(db), True)[0]
    finally:
        db.close()


def checked(root: Path, main: str, scope: str) -> str:
    """What is to be paused or lifted, when it is the team, its main Agent or an Agent of it."""
    if scope in (TEAM, main) or scope in team(root, main):
        return scope
    raise Unknown(scope)
