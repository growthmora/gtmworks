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
send (#4477): the message is then found on the row that holds it now, by its own `message_uid`, or by the uids a row absorbed
(`absorbed_message_uids`): a session compacted in the middle of the Turn may restate the message behind its summary (#4650,
agent/context_compressor.py `_reappend_inflight_user_task`). A message on no row any more has no Turn left to mark. A note the
Engine writes for the Agent as a `user` row (a model or a personality switched, a cut Turn run again) is no person's message,
nor is what a compaction writes with no one's words in it: a bare summary, the task list it kept, the line that stands in for a
person's message, all of it written before the Turn's last word. A summary in front of or behind a person's words, one that restates
another message, and a `hidden` prompt, which begins a Turn of its own, all end the Turn. A reply, a failure that names its error, a boundary already
marked, or a later Turn's boundary are left as they are, so a late or repeated ask changes nothing. The write is the Engine's own store's (store.py
`say_stopped`: its storage interface's merge of a row's display metadata); what it leans on is listed in
docs/engine-probes/stopped-turn.md."""
from __future__ import annotations

import importlib.util
import json
import pathlib
import re

# An Agent's profile, as gtmworks names it (lib/engine/skills.mjs ownProfile), and a stored session's id
# (lib/engine/sessions.mjs sessionIdLike).
AGENT = re.compile(r"^(co|ag)-[0-9a-f]{32}$")
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
AFTER = ("SELECT id, role, display_kind, display_metadata, _compressed_summary, content, tool_calls FROM messages "
         "WHERE session_id = ? AND active = 1 AND id > ? ORDER BY id")
UID = "SELECT message_uid FROM messages WHERE id = ?"
# The row that holds the message of this uid now, its own or one that absorbed it.
NOW = ("SELECT id FROM messages WHERE session_id = :session AND active = 1 AND (message_uid = :uid OR CASE WHEN "
       "json_valid(absorbed_message_uids) THEN EXISTS (SELECT 1 FROM json_each(absorbed_message_uids) WHERE value = :uid) END) "
       "ORDER BY id DESC LIMIT 1")
# The Engine's own `user` rows no person wrote: the same kinds as gtmworks's lib/engine-notes.mjs.
NOTES = ("model_switch", "personality_switch", "auto_continue")
# What the Engine opens a row with that holds someone's words before the summary (agent/context_compressor.py
# `_MERGED_PRIOR_CONTEXT_HEADER`), and how its store writes a message made of parts (`_encode_content`).
PRIOR = "[PRIOR CONTEXT"
PARTS = "\x00json:"
# What a compaction writes as a `user` row beside its summary, with no kind and no flag kept: the Agent's task list
# (tools/todo_tool.py `TODO_INJECTION_HEADER`; folded behind a person's words, the row opens with theirs) and the line that
# stands in when no person's message was left (agent/context_compressor.py `COMPRESSION_CONTINUATION_USER_CONTENT`).
TASKS = "[Your active task list was preserved across context compression]\n"
CONTINUE = ("Continue from the compressed conversation context above. This marker exists because no human user turn was "
            "available.")
# The line that closes the summary, said once in session_reads.py, loaded as names.py loads its neighbour: the dashboard loads
# this file on its own, outside the plugin's package.
_spec = importlib.util.spec_from_file_location("gtmworks_plugin_stops_reads", pathlib.Path(__file__).with_name("session_reads.py"))
_reads = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_reads)
SUMMARY_END = _reads.SUMMARY_END


def _engine():
    import types
    from hermes_cli import profiles
    # The store's module, loaded by its path as names.py loads its neighbour: the dashboard imports this file on its own.
    import importlib.util
    spec = importlib.util.spec_from_file_location("gtmworks_plugin_store", pathlib.Path(__file__).with_name("store.py"))
    store = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(store)
    return types.SimpleNamespace(profiles=profiles.list_profiles, acquire=store.acquire, release=store.release)


def _bare(metadata) -> bool:
    """A boundary that names nothing: no error, no stop (a stored `null`, empty text or an empty object)."""
    if metadata in (None, ""):
        return True
    try:
        read = json.loads(metadata) if isinstance(metadata, str) else metadata
    except ValueError:
        return False
    return read in (None, {}, "")


def _wordless(content, summary) -> bool:
    """Whether a row a compaction wrote carries no one's words: its task list, its stand-in line, or a summary with none
    folded before it and none after its closing line."""
    text = str(content or "")
    if text.startswith(PARTS):
        try:
            text = _reads._text(json.loads(text[len(PARTS):]))
        except ValueError:
            return False
    if not summary:
        return text.startswith(TASKS) or text.strip() == CONTINUE
    _, closed, rest = text.rpartition(SUMMARY_END)
    return not text.lstrip().startswith(PRIOR) and not (closed and rest.strip())


def _closing(conn, session_id, after):
    """The stopped Turn's closing row: the last row before the next person's message after `after` (none when the Turn
    wrote nothing after it, no row is named, or the message is on no row now)."""
    if after is None:
        return None
    uid = conn.execute(UID, (after,)).fetchone()
    if uid is not None and uid[0] is not None:
        now = conn.execute(NOW, {"session": session_id, "uid": uid[0]}).fetchone()
        if now is None:
            return None
        after = now[0]
    last, closed = None, False
    for row in conn.execute(AFTER, (session_id, after)):
        if row[1] == "user":
            # A compaction in the middle of the Turn wrote its rows before the Turn's last word: after one, the same words are
            # a person's own, pasted.
            if row[2] in NOTES or not closed and _wordless(row[5], row[4]):
                continue
            break
        last, closed = row, row[1] == "assistant" and not row[6]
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
    home = pathlib.Path(getattr(found, "path"))
    if not (home / "state.db").is_file():
        return False
    db = engine.acquire(home)
    try:
        # A bare boundary closes its Turn for good, so the row read here is the row marked.
        with db.reading() as conn:
            row = _closing(conn, session_id, after)
        if row is None or row[1] != "assistant" or row[2] != "failed_turn" or not _bare(row[3]):
            return False
        return db.say_stopped(session_id, row[0])
    finally:
        engine.release(db)
