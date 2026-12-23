"""A Turn its person stopped, marked as theirs in the Engine's own session (#3194).

The pinned Engine closes a Turn stopped before it wrote anything with its failed-turn boundary, naming no error and no
stop ("Your request was not processed. Send it again if you still want me to carry it out.", `display_kind:
failed_turn`, `display_metadata: null`; agent/conversation_loop.py `_close_durable_failed_turn`). It writes the same row
when it closes a Turn it could not finish: a Turn cut by an Engine restart or shutdown, a session closed or taken over
under it, or its reaper's stop of a socket that went away. Its `agent_loop_stopped` hook cannot tell them apart either,
since every one of those paths reports itself as a `user_stop` (tui_gateway/session_lifecycle.py
`_interrupt_session_turn`). So gtmworks, which knows the Stops its people pressed, asks for the mark once such a Turn
has ended (lib/engine/turns/events.mjs): its boundary takes `display_metadata.interrupted`, the mark the Engine itself
puts on a Turn stopped mid-reply (agent/message_sanitization.py), and the Conversation reads the Turn as stopped on every
read after. A boundary nobody asked to mark stays bare and reads as a Turn that did not finish (lib/stopped-turn.ts).

The mark goes only on the stopped Turn's own closing row: the last row before the next person's message after the row of
the message that Turn answered (`after`, the Engine's row id gtmworks was told at its send), else the session's newest
row; and only when that row is a bare failed-turn boundary. The Engine may have written the session's rows again since the
send (#4477): the message is then found on the row that holds it now, by its own `message_uid`. A note the Engine writes for
the Agent as a `user` row (a model or a personality switched, a cut Turn run again) is no person's message. A reply, a failure that names its error, a boundary already
marked, or a later Turn's boundary are left as they are, so a late or repeated ask changes nothing. The write is the Engine's own store's (`SessionDB._execute_write`, the transaction its
reactions are written in, hermes_state_messages.py `set_message_reaction`); what it leans on is listed in
docs/engine-probes/stopped-turn.md."""
from __future__ import annotations

import json
import pathlib
import re

# An Agent's profile, as gtmworks names it (lib/engine/skills.mjs ownProfile), and a stored session's id
# (lib/engine/sessions.mjs sessionIdLike).
AGENT = re.compile(r"^(co|ag)-[0-9a-f]{32}$")
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
MARK = json.dumps({"interrupted": True})
AFTER = ("SELECT id, role, display_kind, display_metadata FROM messages WHERE session_id = ? AND active = 1 AND id > ? "
         "ORDER BY id")


# The row that holds the message of row `?` now, when the Engine wrote it again on another.
NOW = ("SELECT held.id FROM messages AS told JOIN messages AS held ON held.session_id = ? AND held.message_uid = told.message_uid "
       "AND held.active = 1 WHERE told.id = ? AND told.message_uid IS NOT NULL ORDER BY held.id DESC LIMIT 1")
# The Engine's own `user` rows no person wrote: the same kinds as gtmworks's lib/engine-notes.mjs.
NOTES = ("model_switch", "personality_switch", "auto_continue")


def _engine():
    import types
    from hermes_cli import profiles
    import hermes_state_registry
    return types.SimpleNamespace(profiles=profiles.list_profiles, acquire=hermes_state_registry.acquire,
                                 release=hermes_state_registry.release)


def _bare(metadata) -> bool:
    """A boundary that names nothing: no error, no stop (a stored `null`, empty text or an empty object)."""
    if metadata in (None, ""):
        return True
    try:
        read = json.loads(metadata) if isinstance(metadata, str) else metadata
    except ValueError:
        return False
    return read in (None, {}, "")


def _closing(conn, session_id, after):
    """The stopped Turn's closing row: the last row before the next person's message after `after` (none when the Turn
    wrote nothing after it, or no row is named)."""
    if after is None:
        return None
    now = conn.execute(NOW, (session_id, after)).fetchone()
    last = None
    for row in conn.execute(AFTER, (session_id, after if now is None else now[0])):
        if row[1] == "user":
            if row[2] in NOTES:
                continue
            break
        last = row
    return last


def mark(profile: str, session_id: str, after=None, *, engine=None) -> bool:
    """The stopped Turn's closing row marked as its person's stop when it is a bare failed-turn boundary. Answers whether
    it was marked; a profile or session that is not there, or an ask naming no row, marks nothing."""
    if not isinstance(profile, str) or not AGENT.match(profile):
        raise ValueError("an Agent profile is named")
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if after is not None and (isinstance(after, bool) or not isinstance(after, int) or after <= 0):
        raise ValueError("the row the stopped Turn answered is a positive whole number")
    engine = engine or _engine()
    found = next((one for one in engine.profiles() if str(getattr(one, "name", "")) == profile), None)
    if found is None:
        return False
    path = pathlib.Path(getattr(found, "path")) / "state.db"
    if not path.is_file():
        return False

    def _do(conn):
        row = _closing(conn, session_id, after)
        if row is None or row[1] != "assistant" or row[2] != "failed_turn" or not _bare(row[3]):
            return False
        conn.execute("UPDATE messages SET display_metadata = ? WHERE id = ?", (MARK, row[0]))
        return True

    db = engine.acquire(path)
    try:
        return bool(db._execute_write(_do))
    finally:
        engine.release(db)
