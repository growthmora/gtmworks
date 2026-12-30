"""A Conversation's own messages, read where its next Turn would be written and never in a sub-agent's session (#3534).

The read lands where Hermes's resume does (session_store.py `landing`): the compression chain's tip, then the deepest of its newest
children that holds messages. Until v1.1.0 Hermes passed over a sub-agent's child only by the `_delegate_from` mark on its
`model_config`, and a row that had lost it was read, and resumed, as the Conversation itself (#3400, #3447, #3558), so this
module walked for itself and gave the marks back. Hermes now passes over such a row by the fact kept as it was made
(`created_source`), and its schema's step 33 gives the marks of older rows back, so the walk is Hermes's alone.
`made_ready` says where it lands, which gtmworks holds a resume to (lib/engine/turns/open.mjs).

A page is Hermes's own read with the compression ancestors, and its display projection. What it leans on is listed in
docs/engine-probes/session-read.md, the check at each Engine pin bump.

The side panel (#4434) asks another thing of the same walk: whether each of its Conversations ended with a question to its
person, and the Agent's last words. The Engine's session list gives a session's first message and never its last, so
`last_words` reads one row a session, the newest message of the Agent's, by the Engine's own index on (session_id, id).

A message keeps its `message_uid` for its life, and its row number only until the Engine writes the session's rows again
(#4477): a compaction or a repair in the middle of a Turn leaves the old row
inactive and writes the message on a new one, with the same uid. The Engine's socket names a message by its row alone, so
`rows_now` says, of rows gtmworks was told, each one's uid and the row that holds that message now.

A file a message names is opened by the message's number (#4414), however long ago it was written: `find` answers the message
that has it, and how many are newer, in one answer, where the pages of `page` were walked over HTTP and only the newest
1,000 messages were.

The files of a Conversation are named by its messages, however many there are (#4482): `files` reads the whole session here
and answers only the rows the Files tab's list is drawn from, where its pages were walked over HTTP and only the newest 1,000
messages were. The Library lists the files of every Conversation of a person's (#4814): `with_files` says which of many
sessions name one at all, so only those are read.

This module needs no web framework: each read is given the Engine's store (session_store.py), so it is tested alone."""
from __future__ import annotations

import hashlib
import json
import re

# A stored session's id (lib/engine/sessions.mjs sessionIdLike), and a profile's name as the Engine's routes take it.
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
PROFILE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
# The largest page the Engine's route answers.
MOST = 500


def page(db, session_id: str, *, offset: int, limit: int, include_compacted: bool):
    """The session the read lands on and its page, newest first as the Engine's `order=latest` reads (in chronological
    order), with its compression ancestors as the Engine's route reads them. None when the store holds no session of
    exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("the offset is a whole number from 0")
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= MOST:
        raise ValueError(f"the limit is 1 to {MOST}")
    if db.session(session_id) is None:
        return None
    landed = db.landing(session_id)
    return landed, as_sent(db, landed, db.messages(landed, limit=limit, offset=offset, compacted=include_compacted))


# The kinds of a message no person typed that begins a Turn, or that Hermes files as such (session_rules/display_kinds.py).
NOTICES = ("internal_notification", "process_complete", "async_delegation_complete")
# What a message's archived rows were first written with: the delivery it came by, and the kind of one no person typed. A chat no
# message was delivered to has nothing to look for, which the Engine's own index of the deliveries answers without its rows.
DELIVERED = "SELECT 1 FROM messages WHERE session_id IN ({}) AND platform_message_id IS NOT NULL LIMIT 1"
SENT = ("SELECT message_uid, platform_message_id, display_kind FROM messages WHERE session_id IN ({}) AND active = 0 AND role = 'user' "
        "AND message_uid IN ({}) AND (platform_message_id IS NOT NULL "
        f"OR display_kind IN {NOTICES}) ORDER BY id")


def as_sent(db, landed: str, rows: list) -> list:
    """The rows, each person's with the delivery (`platform_message_id`) its message came by, and the kind it was first written
    with in `sent_kind`, for `shown`. A compaction writes a message again without the first, and one of an earlier Turn, or the one
    it restates behind its summary, without the second (#5505): both are still on the message's first row, archived, by its own
    uid or by the uids the row absorbed, the last of them first."""
    named = {}
    for at, row in enumerate(rows):
        if row.get("role") == "user" and row.get("message_uid") and not (row.get("platform_message_id") and row.get("display_kind")):
            absorbed = row.get("absorbed_message_uids")
            try:
                absorbed = json.loads(absorbed) if isinstance(absorbed, str) else absorbed
            except ValueError:
                absorbed = None
            named[at] = [row["message_uid"], *(uid for uid in reversed(absorbed if isinstance(absorbed, list) else []) if isinstance(uid, str))]
    if not named:
        return rows
    uids = list(dict.fromkeys(uid for each in named.values() for uid in each))
    line = db.lineage(landed)
    with db.reading() as conn:
        marks = ",".join("?" * len(line))
        if conn.execute(DELIVERED.format(marks), line).fetchone() is None:
            return rows
        found = conn.execute(SENT.format(marks, ",".join("?" * len(uids))), (*line, *uids)).fetchall()
    first = {}
    for uid, delivery, kind in found:
        held = first.setdefault(uid, {})
        for field, value in (("platform_message_id", delivery), ("sent_kind", kind)):
            if value is not None:
                held.setdefault(field, value)
    out = list(rows)
    for at, each in named.items():
        sent = next((first[uid] for uid in each if uid in first), {})
        out[at] = {**rows[at], **{field: value for field, value in sent.items() if not rows[at].get(field)}}
    return out


def shown(project, rows, **how) -> list:
    """The rows as the Engine's own display read shows them (`project`, its `_project_for_display`), but for the kind of a row
    it folded a compaction's summary into (#4624): the Engine takes the row's `display_kind` off with the summary, and a row it
    wrote itself (another Agent's reply coming back, a sub-agent's result) would then read as a person's words. `hidden` stays
    off: it is the summary's own mark, not the message's. A message a compaction wrote again without its kind has the one it was
    first written with (`as_sent`)."""
    kinds = [row.get("sent_kind") if row.get("display_kind") in (None, "", "hidden") else row["display_kind"] for row in rows]
    drawn = project([{key: value for key, value in row.items() if key != "sent_kind"} for row in rows], **how)
    return [{**each, "display_kind": kind}
            if kind and not each.get("display_kind") and (each.get("display_content") is not None or row.get("sent_kind"))
            else each for row, kind, each in zip(rows, kinds, drawn, strict=True)]


# How far under the number asked a message's own may be: a message to several Agents is drawn as one line for each, numbered
# from its own number up (lib/team-chat.ts agentLines).
MOST_BELOW = 49


def number(message_id, message_uid) -> int:
    """The number gtmworks draws a stored message under, and names its files by (lib/team-chat.ts, lib/conversation-messages.ts
    `idOf`): the first ten hex digits of the SHA-1 of its uid, or of its row when it has none."""
    return int(hashlib.sha1(str(message_id if message_uid is None else message_uid).encode()).hexdigest()[:10], 16)


def find(db, session_id: str, *, message=None, below: int = 0, row=None):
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
    if db.session(session_id) is None:
        return None

    def named(message_id, message_uid):
        return message_id == row if message is None else 0 <= message - number(message_id, message_uid) <= below

    landed = db.landing(session_id)
    # The rows alone say whether there is one, before any message is read.
    sessions = db.lineage(landed)
    with db.reading() as conn:
        matching = sum(1 for each in conn.execute(
            f"SELECT id, message_uid FROM messages WHERE session_id IN ({','.join('?' * len(sessions))}) "
            "AND (active = 1 OR compacted = 1)", sessions) if named(each[0], each[1]))
    found = []
    offset = 0
    # The Engine reads a compressed session's lineage whole for any page of it, so it is asked for once.
    size = MOST if len(sessions) == 1 else None
    while matching:
        read = db.messages(landed, limit=size, offset=offset)
        found += [(offset + at, each) for at, each in enumerate(reversed(read)) if named(each["id"], each.get("message_uid"))]
        offset += len(read)
        if size is None or len(read) < size or len(found) >= matching:
            break
    return landed, list(zip([at for at, _ in found], as_sent(db, landed, [each for _, each in found]), strict=True))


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


def _answered_with(row, answers) -> bool:
    """Whether a person's answer to a question the row asked names an image that went with it (#5400)."""
    asked = [each.get("id") for each in _calls(row)
             if isinstance(each.get("function"), dict) and each["function"].get("name") == "clarify"]
    return any(call in answers and any(mark in _text(answers[call][1].get("content")) for mark in IMAGE_MARKS) for call in asked)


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


def files(db, session_id: str, *, skip: int = 0, show=None):
    """The session the read lands on (`page`), the rows its files are listed from, oldest first, and whether older ones are left
    to ask for (`skip`: how many of the newest were told already). A file is drawn where its Turn's reply, or the words beside a
    question or a person's answer to it, names it, so what decides that goes with it: every message of a person's and every one of the Agent's with words
    or with the Engine's mark on it, the last row before a person writes, and what answered the calls beside a file's name.
    Only a row that may name a file, and those answers, carry their words whole. `show` projects a page's rows for display as
    `session-messages` does. None when the store holds no session of exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    if isinstance(skip, bool) or not isinstance(skip, int) or skip < 0:
        raise ValueError("the rows to pass over are a whole number from 0")
    if db.session(session_id) is None:
        return None
    landed = db.landing(session_id)
    # The Engine reads a compressed session's lineage whole for any page of it, so it is asked for once.
    size = MOST if len(db.lineage(landed)) == 1 else None
    # The rows to tell by how many are newer; the tools' answers newer than the last call met, until the call says they matter.
    kept = {}
    answers = {}
    offset = 0
    before_person = True  # Read from the newest: the row met next is the last before a person writes, or the session's last.
    while True:
        read = db.messages(landed, limit=size, offset=offset)
        for at, row in enumerate(reversed(show(read) if show else read)):
            place, role, whole = offset + at, row.get("role"), _names_file(row) or _answered_with(row, answers)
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


def with_files(db, sessions) -> list:
    """Of the sessions named, those whose Agent's words may name a file, in the rows `files` reads (its compression ancestors'
    with them): the only ones the Library has to read. A session the store does not hold names none, and one the store fails on
    is told with them: it is read by itself, and fails by itself, not all that were asked with it."""
    asked = _named(sessions)
    told = []
    with db.reading() as conn:
        for session_id in asked:
            try:
                if db.session(session_id) is None:
                    continue
                lineage = db.lineage(db.landing(session_id))
                # The words as they are stored: one made of parts is their JSON, which holds the same marks.
                rows = conn.execute(f"SELECT content FROM messages WHERE session_id IN ({','.join('?' * len(lineage))}) "
                                    "AND role = 'assistant' AND (active = 1 OR compacted = 1)", lineage)
                if any(isinstance(row[0], str) and names_file(row[0]) for row in rows):
                    told.append(session_id)
            except Exception:  # noqa: BLE001 - Hermes's own errors of a store, or SQLite's: that session is read by itself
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
LAST = f"""SELECT m.id, m.content, m.display_kind, m.display_metadata, m.message_uid, m.timestamp, m.tool_calls, m.finish_reason, EXISTS(
  SELECT 1 FROM messages AS later WHERE later.session_id = m.session_id AND later.id > m.id AND +later.active = 1
    AND later.role = 'user' AND COALESCE(later.display_kind, '') IN ('', 'steer', 'skill_invocation')
    AND COALESCE(later.display_metadata, '') NOT LIKE '%"compaction_inflight_task_restatement"%'
    AND (COALESCE(later.content, '') NOT LIKE '[CONTEXT COMPACTION%' OR INSTR(later.content, '{SUMMARY_END}') > 0
      AND TRIM(SUBSTR(later.content, INSTR(later.content, '{SUMMARY_END}') + {len(SUMMARY_END)}), {BLANK}) != ''
      AND LTRIM(SUBSTR(later.content, INSTR(later.content, '{SUMMARY_END}') + {len(SUMMARY_END)}), {BLANK}) NOT LIKE '{RESTATED}%')
) AS answered FROM messages AS m WHERE m.session_id = ? AND +m.active = 1 AND m.role = 'assistant' AND COALESCE(m.content, '') != ''
  AND COALESCE(m.display_kind, '') != 'hidden' AND m.id < ? ORDER BY m.id DESC LIMIT 1"""
# How many of its messages in a row that say it has nothing to say (#4679) are looked past for the Agent's last words.
MOST_SILENT = 20


# How the store writes a message made of parts (persistence/conversation/messages.py `CONTENT_JSON_PREFIX`).
PARTS = "\x00json:"


def _stored(content):
    """A message as it was written, from the text the store keeps it as."""
    return json.loads(content[len(PARTS):]) if isinstance(content, str) and content.startswith(PARTS) else content


def _text(content) -> str:
    """A message's own words: its text parts when it is made of parts."""
    if isinstance(content, list):
        return "".join(part["text"] for part in content if isinstance(part, dict) and isinstance(part.get("text"), str))
    return content if isinstance(content, str) else ""


# A file the Agent hands with its message is a line of its own (ADR 0028), drawn as the file and not as its words: its tag, or,
# with nothing else on the line but a list's mark or bold, its path in the work folder or a link or a picture that leads to it.
HANDED = re.compile(r"^[ \t]*(?:MEDIA:.*|(?:[-+*•][ \t]+)?[*_`]*(?:MEDIA:.*|/(?:work|opt/data)/[^\n]*\.\w{1,10}"
                    r"|!?\[[^\]\n]*\]\((?![ \t<]*https?:)[^)\n]*\.\w{1,10}>?[ \t]*\))[*_`]*[ \t]*)$", re.MULTILINE)
# Where one sentence ends and the next begins on a line. A small letter begins none ("e.g. this one?"), and a short form ends none.
SENTENCES = re.compile(r"(?<=[.!?؟…])(?<!\b[Vv]s\.)(?<!\b[DM]r\.)(?<!\bMs\.)(?<!\bMrs\.)(?<!\bapprox\.)(?<!\be\.g\.)(?<!\bi\.e\.)[\"'”’»)*_]*\s+(?![a-z])")


def _asks(text: str) -> bool:
    text = HANDED.sub("", text)
    end = len(text)
    while end and (text[end - 1].isspace() or text[end - 1] in AFTER_QUESTION):
        end -= 1
    return end > 0 and text[end - 1] in "?؟"


def _last_sentence(text: str) -> str:
    """The last sentence of a message, without the files it hands."""
    return SENTENCES.split(HANDED.sub("", text).strip().rpartition("\n")[2].strip())[-1][-EXCERPT:]


def _finished(row) -> bool:
    """Whether a message of the Agent's is a reply it finished: not words beside a call, by the rule the chat draws one by
    (lib/conversation-messages.ts toolTurn: calls count unless the row says it stopped), and not cut by its person's stop."""
    called = row["tool_calls"] not in (None, "", "[]") and row["finish_reason"] != "stop"
    return not called and row["finish_reason"] != "tool_calls" and not _stopped(row["display_metadata"])


def _own(project, content) -> str:
    """The Agent's own words in a message of its, without a summary folded into it."""
    said = shown(project, [{"role": "assistant", "content": content}], inline_images=False)[0]
    if said.get("display_content") is None:
        return _text(content)
    text = _text(said["display_content"])
    return "" if text.startswith(RESTATED) else text


def _stopped(metadata) -> bool:
    """Whether a closing row carries the mark of its person's stop (stops.py)."""
    try:
        read = json.loads(metadata) if isinstance(metadata, str) else metadata
    except ValueError:
        return False
    return isinstance(read, dict) and read.get("interrupted") is True


def last_words(db, sessions, project, silence) -> dict:
    """Of each session named, whether its Agent's newest message ends with a question its person has not answered (`asks`),
    and the opening of that message (`words`), read where the session's next Turn would be written. A session the store does
    not hold is left out. A failed Turn's boundary asks nothing: its line is the Engine's own. As the session's newest word it
    says that the person's message got no answer (`unanswered`, #5385), unless the person stopped that Turn (stops.py marks its
    boundary) or wrote again since. `project` is the Engine's
    display read, for a message it folded a compaction's summary into (#4624). `silence` is the Engine's own rule for a reply
    that says it has nothing to say, a reaction being the whole answer (#4679, ``gateway/response_filters.py``): such a message
    is looked past, and a marker that closes a real one is dropped, as the chat draws neither (lib/silent-reply.mjs).
    Where a reply the Agent finished is what asks, `question` is its last sentence (`words`), the number the chat draws that
    message under (`message`) and when it was written (`at`), for the Inbox's chats that ended on a question (#5560); else None."""
    asked = _named(sessions)
    told = {}
    with db.reading() as conn:
        for session_id in asked:
            if conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone() is None:
                continue
            landed, before, text, answered, unanswered = db.landing(session_id), 2 ** 63 - 1, "", False, False
            said = None
            for looked in range(MOST_SILENT):
                row = conn.execute(LAST, (landed, before)).fetchone()
                if row is None:
                    break
                if row["display_kind"] == "failed_turn":
                    unanswered = looked == 0 and not row["answered"] and not _stopped(row["display_metadata"])
                    break
                own = _own(project, _stored(row["content"]))
                if not silence.is_intentional_silence_response(own):
                    text, answered, said = silence.strip_trailing_silence_marker(own), row["answered"], row
                    break
                before = row["id"]
            asks = _asks(text) and not answered
            told[session_id] = {"asks": asks, "words": text.strip()[:EXCERPT], "unanswered": unanswered, "question": None if not asks or not _finished(said) else {
                "words": _last_sentence(text), "message": number(said["id"], said["message_uid"]), "at": said["timestamp"]}}
    return told


# How many rows one ask names: a Conversation's Turns that are still followed are a few.
MOST_ROWS = 50
UID = "SELECT message_uid FROM messages WHERE id = ?"
# The one active row of a message in a session, by the Engine's own index on (session_id, message_uid).
NOW = "SELECT id FROM messages WHERE session_id = ? AND message_uid = ? AND active = 1 ORDER BY id DESC LIMIT 1"


def rows_now(db, session_id: str, rows):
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
    with db.reading() as conn:
        if conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone() is None:
            return None
        landed = db.landing(session_id)
        told = {}
        for row in dict.fromkeys(rows):
            held = conn.execute(UID, (row,)).fetchone()
            if held is None or not held[0]:
                continue
            now = conn.execute(NOW, (landed, held[0])).fetchone()
            told[str(row)] = {"uid": held[0], "row": None if now is None else now[0]}
    return told


def made_ready(db, session_id: str):
    """The session the Engine's resume of this one lands on, or None when the store holds no session of exactly this id."""
    if not isinstance(session_id, str) or not SESSION.match(session_id):
        raise ValueError("a stored session is named")
    return None if db.session(session_id) is None else db.landing(session_id)
