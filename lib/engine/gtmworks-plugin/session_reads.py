"""A Conversation's own messages, read where its next Turn would be written and never in a sub-agent's session (#3534).

The Engine's read of a session's messages (GET /api/sessions/{id}/messages, v0.23.0 hermes_cli/web_routers/sessions.py
`get_session_messages`) reads the session its resume would land on: `resolve_resume_session_id` (hermes_state_messages.py)
follows the compression chain to its tip, then walks `parent_session_id` forward, the newest child at each step, to the
deepest session holding messages. It passes over a sub-agent's child only by the `_delegate_from` mark on its
`model_config`; a live sub-agent's row was seen without it (docs/engine-probes/conversation-socket.md, section 8), and a
Conversation whose Agent delegated was then read as its sub-agent's session, so gtmworks drew nothing (#3400, #3447).
Worse, a newer sub-agent child with no rows yet makes the walk stop there and answer the parent, so a read across two
pages could join the rows of two sessions (#3534's controls).

This read is the Engine's own, but for that one step: a child whose own row says it was made by a sub-agent
(`source = 'subagent'`, the row's fact that does not depend on the mark) is never a continuation, whatever its marks and
whether or not it holds rows. Everything else is the Engine's: its compression-chain step (`_CHAIN_STEP_SQL`), its child
step built from its own SQL helpers in the same order, its `get_messages` with the compression ancestors, and its
display projection, so a page reads as the Engine's route answers it for a session no sub-agent ran in. What it leans on
is listed in docs/engine-probes/session-read.md, the check at each Engine pin bump.

The resume (#3558) walks the same way (`session.resume`'s `_resume_follow_tip` calls `resolve_resume_session_id`), so a
Conversation whose sub-agent's row lost its mark could not take a new message: the resume landed in the sub-agent's
session, and gtmworks refuses to open it (lib/engine/turns/open.mjs). `restore_marks` gives each such row back the mark the
Engine writes on every sub-agent's row it makes (`gateway/session_worker_child.py`: `_delegate_from` naming its parent), as
the Engine's own schema migration v16 restores it on rows that predate it (`hermes_state_schema.py`), through the Engine's
own `patch_session_model_config`, on the store the Engine's registry shares with its gateway (`hermes_state_registry.acquire`,
as stops.py writes): the dashboard's maintenance write is refused while the gateway runs. Only a child whose row says a sub-agent made it and that carries no `_delegate_from`, on
the walk from the Conversation's session, is touched; the Engine's resume then lands where `tip` does.

The side panel (#4434) asks a third thing of the same walk: whether each of its Conversations ended with a question to its
person, and the Agent's last words. The Engine's session list gives a session's first message and never its last, so
`last_words` reads one row a session, the newest message of the Agent's, by the Engine's own index on (session_id, id).

A message keeps its `message_uid` for its life, and its row number only until the Engine writes the session's rows again
(#4477): a compaction or a repair in the middle of a Turn (hermes_state_messages.py `replace_messages`) leaves the old row
inactive and writes the message on a new one, with the same uid. The Engine's socket names a message by its row alone, so
`rows_now` says, of rows gtmworks was told, each one's uid and the row that holds that message now.

A file a message names is opened by the message's number (#4414), however long ago it was written: `find` answers the message
that has it, and how many are newer, in one answer, where the pages of `page` were walked over HTTP and only the newest
1,000 messages were.

The files of a Conversation are named by its messages, however many there are (#4482): `files` reads the whole session here
and answers only the rows the Files tab's list is drawn from, where its pages were walked over HTTP and only the newest 1,000
messages were. The Library lists the files of every Conversation of a person's (#4814): `with_files` says which of many
sessions name one at all, so only those are read.

This module needs no web framework: `tip`, `page`, `find`, `files`, `with_files`, `last_words`, `rows_now` and `unmarked` are given the
Engine's store and SQL, so they are tested alone."""
from __future__ import annotations

import hashlib
import json
import logging
import re
import sqlite3

logger = logging.getLogger(__name__)

# A stored session's id (lib/engine/sessions.mjs sessionIdLike), and a profile's name as the Engine's routes take it.
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# The largest page the Engine's route answers, and its walk's depth (resolve_resume_session_id).
MOST = 500
DEPTH = 32
# The compression chain's own bound (hermes_state_compression.py `_CHAIN_CAP`) when the Engine's cannot be read.
CHAIN = 1000
NOT_SUBAGENT = "  AND COALESCE(child.source, '') != 'subagent'\n"


def _without_subagents(sql: str) -> str:
    """The Engine's child step with one more condition, put before its single ORDER BY."""
    if sql.count("ORDER BY") != 1:
        raise RuntimeError("the Engine's child step is not the one this read was written for")
    return sql.replace("ORDER BY", NOT_SUBAGENT + "ORDER BY", 1)


def engine_sql():
    """The two steps of the walk, from the Engine's own SQL (hermes_state_compression.py `_CHAIN_STEP_SQL`, and the child
    step of hermes_state_messages.py `resolve_resume_session_id`, built from the same helpers), each passing over a
    sub-agent's child."""
    import hermes_state_compression as compression
    from hermes_state_common import _RESET_END_REASONS_SQL, _legacy_reset_child_sql, _sql_json_extract
    child = ("SELECT id FROM sessions AS child WHERE child.parent_session_id = ? "
             f"  AND {_sql_json_extract('child.model_config', '$._branched_from')} IS NULL "
             f"  AND {_sql_json_extract('child.model_config', '$._delegate_from')} IS NULL "
             f"  AND {_sql_json_extract('child.model_config', '$._reset_from')} IS NULL "
             f"  AND NOT {_legacy_reset_child_sql('child', _RESET_END_REASONS_SQL)} "
             "  AND COALESCE(child.source, '') != 'tool' "
             "ORDER BY child.started_at DESC, child.id DESC LIMIT 1")
    return (_without_subagents(compression._CHAIN_STEP_SQL), _without_subagents(child),
            getattr(compression, "_CHAIN_CAP", CHAIN))


def _first(row):
    if row is None:
        return None
    try:
        return row["id"]
    except (TypeError, IndexError, KeyError):
        return row[0]


def tip(conn, session_id: str, chain_step: str, child_step: str, chain_cap: int = CHAIN) -> str:
    """Where the Engine's resume of `session_id` lands, no sub-agent's child taken: the compression chain's tip, then the
    deepest of its newest children that holds messages; the chain's tip when none does."""
    current = session_id
    seen = {current}
    for _ in range(chain_cap):
        found = _first(conn.execute(chain_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        current = found
    start = current
    best = None
    seen = {current}
    for _ in range(DEPTH):
        if conn.execute("SELECT 1 FROM messages WHERE session_id = ? LIMIT 1", (current,)).fetchone() is not None:
            best = current
        found = _first(conn.execute(child_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        current = found
    return best if best is not None else start


def page(db, session_id: str, *, offset: int, limit: int, include_compacted: bool, sql=None):
    """The session the read lands on and its page, newest first as the Engine's `order=latest` reads (in chronological
    order), with its compression ancestors as the Engine's route reads them. None when the store holds no session of
    exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("the offset is a whole number from 0")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MOST:
        raise ValueError(f"the limit is 1 to {MOST}")
    if db.get_session(session_id) is None:
        return None
    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
    return landed, db.get_messages(landed, limit=limit, offset=offset, latest=True,
                                   include_compacted=include_compacted, include_ancestors=True)


def shown(project, rows, **how) -> list:
    """The rows as the Engine's own display read shows them (`project`, its `_project_for_display`), but for the kind of a row
    it folded a compaction's summary into (#4624): the Engine takes the row's `display_kind` off with the summary, and a row it
    wrote itself (another Agent's reply coming back, a sub-agent's result) would then read as a person's words. `hidden` stays
    off: it is the summary's own mark, not the message's."""
    return [{**each, "display_kind": row["display_kind"]}
            if each.get("display_content") is not None and not each.get("display_kind") and row.get("display_kind") not in (None, "", "hidden")
            else each for row, each in zip(rows, project(rows, **how), strict=True)]


# How far under the number asked a message's own may be: a message to several Agents is drawn as one line for each, numbered
# from its own number up (lib/team-chat.ts agentLines).
MOST_BELOW = 49


def number(message_id, message_uid) -> int:
    """The number gtmworks draws a stored message under, and names its files by (lib/team-chat.ts, lib/conversation-messages.ts
    `idOf`): the first ten hex digits of the SHA-1 of its uid, or of its row when it has none."""
    return int(hashlib.sha1(str(message_id if message_uid is None else message_uid).encode()).hexdigest()[:10], 16)


def find(db, session_id: str, *, message=None, below: int = 0, row=None, sql=None):
    """The session the read lands on (`page`), and each message a page shows that has this number (`message`, or up to `below`
    under it) or is this row (`row`), newest first, with how many messages are newer than it. Rows of one message that a page
    shows apart (a tool's answer the Engine pruned, beside its original) share a number. None when the store holds no session of
    exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if (message is None) == (row is None):
        raise ValueError("a message is named by its number or by its row")
    if not 0 <= below <= MOST_BELOW:
        raise ValueError(f"at most {MOST_BELOW} under the number")
    if db.get_session(session_id) is None:
        return None

    def named(message_id, message_uid):
        return message_id == row if message is None else 0 <= message - number(message_id, message_uid) <= below

    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
    # The rows alone say whether there is one, before any message is read.
    sessions = db._resume_lineage_ids(landed)
    with db._read_ctx() as conn:
        matching = sum(1 for each in conn.execute(
            f"SELECT id, message_uid FROM messages WHERE session_id IN ({','.join('?' * len(sessions))}) "
            "AND (active = 1 OR compacted = 1)", sessions) if named(each[0], each[1]))
    found = []
    offset = 0
    # The Engine reads a compressed session's lineage whole for any page of it, so it is asked for once.
    size = MOST if len(sessions) == 1 else None
    while matching:
        read = db.get_messages(landed, limit=size, offset=offset, latest=True, include_compacted=True, include_ancestors=True)
        found += [(offset + at, each) for at, each in enumerate(reversed(read)) if named(each["id"], each.get("message_uid"))]
        offset += len(read)
        if size is None or len(read) < size or len(found) >= matching:
            break
    return landed, found


# The words a row that may name a file holds: a person's image as the Engine keeps it on their row, and what an Agent names one
# by (ADR 0028), in small letters: its tag, a path in the work folder or to what the Engine made for it, a picture, or a link to
# anywhere but the web. More rows may hold them than name a file: which do is gtmworks's to say (lib/media-tags.mjs,
# lib/conversation-messages.ts messageParts). A new way to name a file there gets its mark here, or its row is told cut short
# and its session or Task is not read for the Library.
IMAGE_MARKS = ("@image:", "[Image attached at: ", "[screenshot")
FILE_MARKS = ("media:", "/work/", "/cache/generated/", "<img", "<video", "<audio")
FILE_LINK = re.compile(r"\]\((?![ \t<]*https?:)")
# What is told of a row, and how much of the words of one that names no file: what says whose turn it is of, and how it ended.
FILE_FIELDS = ("id", "message_uid", "role", "content", "timestamp", "finish_reason", "tool_call_id", "display_kind",
               "display_metadata", "compacted", "display_content", "absorbed_message_uids")
FILE_WORDS = 400
# How much one answer carries, far under the most gtmworks reads of one (lib/engine/transport.mjs bodyLimit); past it, the
# older rows are asked for next.
FILE_ANSWER = 2 * 1024 * 1024


def names_file(words: str) -> bool:
    """Whether an Agent's words may name a file."""
    words = words.lower()
    return any(mark in words for mark in FILE_MARKS) or FILE_LINK.search(words) is not None


def _names_file(row) -> bool:
    words = _text(row.get("content"))
    if row.get("role") == "user":
        return any(mark in words for mark in IMAGE_MARKS)
    return row.get("role") == "assistant" and names_file(words)


def _calls(row) -> list:
    calls = row.get("tool_calls")
    return [each for each in calls if isinstance(each, dict)] if isinstance(calls, list) else []


def _told(row, whole: bool) -> dict:
    """A row as the list needs it: its words whole or their opening, and of its calls what was called and, of a question, what
    was asked."""
    told = {name: row[name] for name in FILE_FIELDS if row.get(name) is not None}
    if not whole:
        for words in ("content", "display_content"):
            if words in told:
                told[words] = _text(told[words])[:FILE_WORDS]
    called = []
    for each in _calls(row):
        function = each.get("function") if isinstance(each.get("function"), dict) else {}
        name = function.get("name")
        called.append({"id": each.get("id"), "function": {"name": name, "arguments": function.get("arguments") if name == "clarify" else "{}"}})
    if called:
        told["tool_calls"] = called
    return told


def files(db, session_id: str, *, skip: int = 0, show=None, sql=None):
    """The session the read lands on (`page`), the rows its files are listed from, oldest first, and whether older ones are left
    to ask for (`skip`: how many of the newest were told already). A file is drawn where its Turn's reply, or the words beside a
    question, names it, so what decides that goes with it: every message of a person's and every one of the Agent's with words
    or with the Engine's mark on it, the last row before a person writes, and what answered the calls beside a file's name.
    Only a row that may name a file, and those answers, carry their words whole. `show` projects a page's rows for display as
    `session-messages` does. None when the store holds no session of exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if isinstance(skip, bool) or not isinstance(skip, int) or skip < 0:
        raise ValueError("the rows to pass over are a whole number from 0")
    if db.get_session(session_id) is None:
        return None
    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
    # The Engine reads a compressed session's lineage whole for any page of it, so it is asked for once.
    size = MOST if len(db._resume_lineage_ids(landed)) == 1 else None
    # The rows to tell by how many are newer; the tools' answers newer than the last call met, until the call says they matter.
    kept = {}
    answers = {}
    offset = 0
    before_person = True  # Read from the newest: the row met next is the last before a person writes, or the session's last.
    while True:
        read = db.get_messages(landed, limit=size, offset=offset, latest=True, include_compacted=True, include_ancestors=True)
        for at, row in enumerate(reversed(show(read) if show else read)):
            place, role, whole = offset + at, row.get("role"), _names_file(row)
            if whole or before_person or role == "user" or role == "assistant" and (row.get("display_kind") or row.get("display_metadata") or _text(row.get("content")).strip()):
                kept[place] = _told(row, whole)
            if role == "tool":
                answers[row.get("tool_call_id")] = (place, row)
            elif role == "assistant" and _calls(row):
                for each in _calls(row) if whole else ():
                    if each.get("id") in answers:
                        answered, answer = answers[each["id"]]
                        kept[answered] = _told(answer, True)
                answers = {}
            before_person = role == "user"
        offset += len(read)
        if size is None or len(read) < size:
            break
    places = sorted(kept)[skip:]
    told = []
    length = 0
    for place in places:
        length += len(json.dumps(kept[place], ensure_ascii=False, default=str).encode("utf-8", "replace"))
        if told and length > FILE_ANSWER:
            break
        told.append(kept[place])
    return landed, told[::-1], len(told) < len(places)


# How many sessions one ask names (a side panel lists far fewer), and how much of the last message is told.
MOST_ASKED = 200
EXCERPT = 400


def _named(sessions) -> list:
    if not isinstance(sessions, list) or len(sessions) > MOST_ASKED:
        raise ValueError(f"at most {MOST_ASKED} sessions are named")
    if not all(isinstance(one, str) and SESSION.match(one) for one in sessions):
        raise ValueError("stored sessions are named")
    return list(dict.fromkeys(sessions))


def with_files(db, sessions, *, sql=None) -> list:
    """Of the sessions named, those whose Agent's words may name a file, in the rows `files` reads (its compression ancestors'
    with them): the only ones the Library has to read. A session the store does not hold names none, and one the store fails on
    is told with them: it is read by itself, and fails by itself, not all that were asked with it."""
    asked = _named(sessions)
    chain_step, child_step, chain_cap = sql or engine_sql()
    told = []
    for session_id in asked:
        try:
            if db.get_session(session_id) is None:
                continue
            with db._read_ctx() as conn:
                landed = tip(conn, session_id, chain_step, child_step, chain_cap)
            lineage = db._resume_lineage_ids(landed)
            # The words as they are stored: one made of parts is their JSON, which holds the same marks.
            with db._read_ctx() as conn:
                rows = conn.execute(f"SELECT content FROM messages WHERE session_id IN ({','.join('?' * len(lineage))}) "
                                    "AND role = 'assistant' AND (active = 1 OR compacted = 1)", lineage)
                if any(isinstance(row[0], str) and names_file(row[0]) for row in rows):
                    told.append(session_id)
        except sqlite3.Error:
            told.append(session_id)
    return told


# What may stand after a question mark that ends a message: space, a closing quote or bracket, bold or italics.
AFTER_QUESTION = "\"'”’»)*_"
# The newest message of the Agent's in a session, and whether the person wrote after it. What the Engine writes as the
# person's is no answer: a changed model, a finished process, a nudge, a compaction's summary, or a request it wrote again after
# one (by its own mark on the row, or behind the summary). A summary it wrote in front of the person's own message is one, by the
# words after its end (#4624; lib/compaction-carrier.mjs reads the same two lines of the Engine's). The `+` keeps SQLite on the
# index of (session_id, id), whose order this is: by the one of (session_id, active, timestamp) it would read and sort the
# whole session.
SUMMARY_END = "--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---"
RESTATED = ("[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. "
            "Continue it; do not start over.]")
BLANK = "' ' || CHAR(9, 10, 13)"
LAST = f"""SELECT m.content, m.display_kind, EXISTS(
  SELECT 1 FROM messages AS later WHERE later.session_id = m.session_id AND later.id > m.id AND +later.active = 1
    AND later.role = 'user' AND COALESCE(later.display_kind, '') IN ('', 'steer', 'skill_invocation')
    AND COALESCE(later.display_metadata, '') NOT LIKE '%"compaction_inflight_task_restatement"%'
    AND (COALESCE(later.content, '') NOT LIKE '[CONTEXT COMPACTION%' OR INSTR(later.content, '{SUMMARY_END}') > 0
      AND TRIM(SUBSTR(later.content, INSTR(later.content, '{SUMMARY_END}') + {len(SUMMARY_END)}), {BLANK}) != ''
      AND LTRIM(SUBSTR(later.content, INSTR(later.content, '{SUMMARY_END}') + {len(SUMMARY_END)}), {BLANK}) NOT LIKE '{RESTATED}%')
) FROM messages AS m WHERE m.session_id = ? AND +m.active = 1 AND m.role = 'assistant' AND COALESCE(m.content, '') != ''
  AND COALESCE(m.display_kind, '') != 'hidden' ORDER BY m.id DESC LIMIT 1"""


def _text(content) -> str:
    """A message's own words: its text parts when it is made of parts."""
    if isinstance(content, list):
        return "".join(part["text"] for part in content if isinstance(part, dict) and isinstance(part.get("text"), str))
    return content if isinstance(content, str) else ""


# A file the Agent hands with its message is a line of its own (ADR 0028), drawn as the file and not as its words.
HANDED = re.compile(r"^[ \t]*MEDIA:.*$", re.MULTILINE)


def _asks(text: str) -> bool:
    text = HANDED.sub("", text)
    end = len(text)
    while end and (text[end - 1].isspace() or text[end - 1] in AFTER_QUESTION):
        end -= 1
    return end > 0 and text[end - 1] in "?؟"


def _own(project, content) -> str:
    """The Agent's own words in a message of its, without a summary folded into it."""
    said = shown(project, [{"role": "assistant", "content": content}], inline_images=False)[0]
    if said.get("display_content") is None:
        return _text(content)
    text = _text(said["display_content"])
    return "" if text.startswith(RESTATED) else text


def last_words(db, sessions, project, *, sql=None) -> dict:
    """Of each session named, whether its Agent's newest message ends with a question its person has not answered (`asks`),
    and the opening of that message (`words`), read where the session's next Turn would be written. A session the store does
    not hold is left out. A failed Turn's boundary asks nothing: its line is the Engine's own. `project` is the Engine's
    display read, for a message it folded a compaction's summary into (#4624)."""
    asked = _named(sessions)
    chain_step, child_step, chain_cap = sql or engine_sql()
    told = {}
    with db._read_ctx() as conn:
        for session_id in asked:
            if conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone() is None:
                continue
            row = conn.execute(LAST, (tip(conn, session_id, chain_step, child_step, chain_cap),)).fetchone()
            text = "" if row is None or row[1] == "failed_turn" else _own(project, db._decode_content(row[0]))
            told[session_id] = {"asks": _asks(text) and not row[2], "words": text.strip()[:EXCERPT]}
    return told


# How many rows one ask names: a Conversation's Turns that are still followed are a few.
MOST_ROWS = 50
UID = "SELECT message_uid FROM messages WHERE id = ?"
# The one active row of a message in a session, by the Engine's own index on (session_id, message_uid).
NOW = "SELECT id FROM messages WHERE session_id = ? AND message_uid = ? AND active = 1 ORDER BY id DESC LIMIT 1"


def rows_now(db, session_id: str, rows, *, sql=None):
    """Of each row named, the `uid` of the message written on it and the `row` that holds that message now where the
    session's next Turn would be written: another number once the Engine wrote the session's rows again, null once a cut took
    the message. A row the store does not hold, or one with no uid, is left out. None when the store holds no session of
    exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if not isinstance(rows, list) or not 0 < len(rows) <= MOST_ROWS:
        raise ValueError(f"1 to {MOST_ROWS} rows are named")
    if any(isinstance(row, bool) or not isinstance(row, int) or row <= 0 for row in rows):
        raise ValueError("a row is a positive whole number")
    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        if conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone() is None:
            return None
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
        told = {}
        for row in dict.fromkeys(rows):
            held = conn.execute(UID, (row,)).fetchone()
            if held is None or not held[0]:
                continue
            now = conn.execute(NOW, (landed, held[0])).fetchone()
            told[str(row)] = {"uid": held[0], "row": None if now is None else now[0]}
    return told


# The sub-agent children of one session, with their model_config, read whole so the mark is looked for in Python: the
# Engine's own JSON parse is tolerant, and a row whose config is not JSON is read as having none.
SUBAGENT_CHILDREN = "SELECT id, model_config FROM sessions WHERE parent_session_id = ? AND COALESCE(source, '') = 'subagent'"


def _marked(config) -> bool:
    if not config:
        return False
    try:
        parsed = json.loads(config)
    except (TypeError, ValueError):
        return False
    return isinstance(parsed, dict) and parsed.get("_delegate_from") is not None


def unmarked(conn, session_id: str, chain_step: str, child_step: str, chain_cap: int = CHAIN) -> list:
    """The sub-agent children with no `_delegate_from`, each with its parent, under every session the walk from
    `session_id` passes (the compression chain to its tip, then the newest children `tip` takes), in the walk's order."""
    visited = [session_id]
    seen = {session_id}
    current = session_id
    for _ in range(chain_cap):
        found = _first(conn.execute(chain_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        visited.append(found)
        current = found
    for _ in range(DEPTH):
        found = _first(conn.execute(child_step, (current,)).fetchone())
        if not found or found in seen:
            break
        seen.add(found)
        visited.append(found)
        current = found
    lost = []
    for parent in visited:
        for row in conn.execute(SUBAGENT_CHILDREN, (parent,)).fetchall():
            child, config = (row["id"], row["model_config"]) if hasattr(row, "keys") else (row[0], row[1])
            if not _marked(config):
                lost.append((child, parent))
    return lost


def restore_marks(db, session_id: str, *, sql=None):
    """Each sub-agent child on the walk from `session_id` that lost its mark given it back (`_delegate_from`: its parent),
    through the Engine's own `patch_session_model_config`. Answers the session the resume now lands on and the children
    marked, or None when the store holds no session of exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if db.get_session(session_id) is None:
        return None
    chain_step, child_step, chain_cap = sql or engine_sql()
    with db._read_ctx() as conn:
        lost = unmarked(conn, session_id, chain_step, child_step, chain_cap)
    for child, parent in lost:
        db.patch_session_model_config(child, {"_delegate_from": parent})
    with db._read_ctx() as conn:
        landed = tip(conn, session_id, chain_step, child_step, chain_cap)
    return landed, [child for child, _ in lost]


# A sub-agent's row that names its parent and not what it is. The Engine's own migration marked the ones from before the
# mark by the same two facts (hermes_state_schema.py, v16).
_UNMARKED_HELPERS = ("SELECT id, parent_session_id FROM sessions WHERE source = 'subagent' AND parent_session_id IS NOT NULL "
                     "AND json_valid(COALESCE(model_config, '{}')) "
                     "AND json_extract(COALESCE(model_config, '{}'), '$._delegate_from') IS NULL")


def _store(profile: str, engine):
    """The path of a profile's store, or None when the profile or its store is not there."""
    import pathlib
    home = engine.home(profile) if PROFILE.match(profile) else None
    path = pathlib.Path(home) / "state.db" if home is not None else None
    return path if path is not None and path.is_file() else None


def mark_helper(profile: str, parent: str, child: str, *, engine=None) -> bool:
    """A sub-agent's row marked as it begins. The Engine means to (tools/delegate_tool.py: `_delegate_from` in what the row is
    made with), but has made the row by then, with none (tools/delegate_tool_child_run.py `_reserve_child_transcript`), and
    what is written there first stays. Whatever follows a chat to its newest session then went into the sub-agent's: a
    person's next message after a restart, and the word that the sub-agent had ended or was cut. A Team chat refused every
    message from then on (`permission_denied`), as the session the Engine found was not the one that was named."""
    engine = engine or _engine()
    if not all(isinstance(each, str) and SESSION.match(each) for each in (parent, child)) or (path := _store(profile, engine)) is None:
        return False
    db = engine.acquire(path)
    try:
        row = db.get_session(child)
        # One that another Agent's profile runs is in that profile's store.
        if row is None or row.get("source") != "subagent" or row.get("parent_session_id") != parent:
            return False
        db.patch_session_model_config(child, {"_delegate_from": parent})
        return True
    finally:
        engine.release(db)


def mark_helpers(profile: str, *, engine=None) -> int:
    """Every sub-agent's row of the profile that went without its mark is given it, so a chat it shut opens again. Answers how
    many were."""
    engine = engine or _engine()
    if (path := _store(profile, engine)) is None:
        return 0
    db = engine.acquire(path)
    try:
        with db._read_ctx() as conn:
            lost = [(row[0], row[1]) for row in conn.execute(_UNMARKED_HELPERS).fetchall()]
        for child, parent in lost:
            db.patch_session_model_config(child, {"_delegate_from": parent})
        return len(lost)
    finally:
        engine.release(db)


def mark_helpers_beside(profile: str):
    """`mark_helpers` as the plugin loads, beside everything else the Engine starts with."""
    import threading

    def work() -> None:
        try:
            if marked := mark_helpers(profile):
                logger.info("gtmworks: %d sub-agents' sessions were marked", marked)
        except Exception:  # noqa: BLE001 - one not marked is marked as its chat is opened again
            logger.warning("gtmworks: older sub-agents' sessions were not marked", exc_info=True)

    thread = threading.Thread(target=work, name="gtmworks-helper-marks", daemon=True)
    thread.start()
    return thread


def _engine():
    import types
    from hermes_cli import profiles
    import hermes_state_registry
    return types.SimpleNamespace(home=lambda name: profiles.get_profile_dir(name) if profiles.profile_exists(name) else None, acquire=hermes_state_registry.acquire,
                                 release=hermes_state_registry.release)


def restore_profile_marks(profile: str, session_id: str, *, engine=None):
    """`restore_marks` on the profile's own store, as the Engine's registry shares it with its gateway. None when the
    profile or its store is not there, or the store holds no such session."""
    if not isinstance(profile, str) or not PROFILE.match(profile):
        raise ValueError("a profile is named")
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    engine = engine or _engine()
    # The one profile's folder by its name: the Engine's list of profiles reads every profile's settings (#4510).
    import pathlib
    home = engine.home(profile)
    if home is None:
        return None
    path = pathlib.Path(home) / "state.db"
    if not path.is_file():
        return None
    db = engine.acquire(path)
    try:
        return restore_marks(db, session_id)
    finally:
        engine.release(db)
