"""An Agent's own reaction on a person's message of the chat it is in (#4567, spec #4560).

Hermes writes it: ``tools/react_to_message_tool.py`` puts the emoji on the message's own row of the session, one for each
message, and tells the open chats at once (``message.reaction``). Hermes's own tool stays off with the rest of its Desktop
toolset (ADR 0042, ``desktop_ui``); this one is on in gtmworks's chats, and adds what the chat needs of it:

- one of the six gtmworks draws (lib/message-reactions.mjs), as any other would be kept and never seen;
- a person's message, never a line the Engine, a Routine or another Agent wrote in the person's place;
- a message of this session alone: the Agent counts back from the newest and names no row;
- the same reaction asked for twice stays. Hermes's own takes it off, as a second press of a person's does.
"""
from __future__ import annotations

import json
import logging
import re

from . import presses, surface
from .session_reads import RESTATED, SUMMARY_END

logger = logging.getLogger(__name__)

TOOL = "gtmworks_react"
# The six, as lib/message-reactions.mjs writes them (tests/plugin-reactions.test.mjs holds the two together).
EMOJIS = ("👍", "👎", "❤️", "✅", "👀", "💡")
SCHEMA = {
    "name": TOOL,
    "description": ("React to a person's message in this chat with one emoji, where a person would: thanks, a plan you "
                    "agree with, a job done. Now and then, never on every message. Never write about the reaction: it "
                    f"shows on their message. One of {' '.join(EMOJIS)}. Another replaces yours; an empty text takes it "
                    "back. When the reaction is your whole answer, as to a thanks, end your turn with exactly NO_REPLY and "
                    "nothing else: the chat shows the reaction alone. Never when they asked you for something."),
    "parameters": {
        "type": "object",
        "properties": {
            "emoji": {"type": "string", "description": f"One of {' '.join(EMOJIS)}, or an empty text to take yours back."},
            "messages_back": {"type": "integer", "description": ("Only for an earlier message: 1 is the person's message "
                                                                 "before the newest, 2 the one before that.")},
        },
        "required": ["emoji"],
    },
}
CHATS = ("tui", "cli")
# How far back a person's message is looked for.
MOST = 200

ONE_OF = f"React with one of {' '.join(EMOJIS)}, or an empty text to take your reaction back."
NO_CHAT = "You are not in a chat with a person here, so there is no message to react to."
NO_MESSAGE = "This chat has no such message of a person's."
FAILED = "The reaction was not kept just now. Carry on without it, and do not mention it."

# Who wrote a message of a Team chat is said by the head gtmworks puts over a person's (lib/team-chat.ts personHead), after
# the lines naming their files; another Agent's has the robot in it.
HEAD = re.compile(r"\A(?:(?:@file:[^\n]+\n)+\n)?Message from (?!🤖)[^:\n]+: ?")
# In a private Conversation, the marks a person's own message may carry (session_reads.py LAST), and what the Engine writes
# with no mark in the person's place. A Team chat's rows all carry the Engine's mark of a delivered message: the head tells.
PERSON = ("", "steer", "skill_invocation")
ENGINE = ("[CONTEXT COMPACTION", RESTATED)


def _refused(error: str) -> str:
    return json.dumps({"success": False, "error": error}, ensure_ascii=False)


def _bare(emoji) -> str:
    return str(emoji).replace("\ufe0f", "").strip()


def _of_person(row, platform: str) -> bool:
    if row.get("role") != "user":
        return False
    said = row.get("content")
    if isinstance(said, list):
        said = "\n".join(str(part.get("text") or "") for part in said if isinstance(part, dict))
    said = str(said or "")
    # A compaction may fold its summary in front of the person's own words (#4624): the words after its end are theirs.
    if said.startswith("[CONTEXT COMPACTION") and SUMMARY_END in said:
        said = said.split(SUMMARY_END, 1)[1].lstrip()
    if platform == "cli":
        return row.get("display_kind") != "hidden" and bool(HEAD.match(said))
    return (row.get("display_kind") or "") in PERSON and bool(said.strip()) and not said.startswith(ENGINE) and not presses.TASK_NEWS.match(said)


def _engine():
    import types
    from . import session_store
    from tools.react_to_message_tool import react_to_message_tool
    return types.SimpleNamespace(acquire=session_store.acquire, release=session_store.release, react=react_to_message_tool)


def react(args, *, session_id: str, platform: str, engine=None) -> str:
    """The Agent's reaction put on a person's message of this session, changed or taken back."""
    args = args if isinstance(args, dict) else {}
    wanted = _bare(args.get("emoji") or "")
    emoji = next((one for one in EMOJIS if _bare(one) == wanted), None)
    if emoji is None and (wanted or "emoji" not in args):
        return _refused(ONE_OF)
    back = args.get("messages_back") or 0
    if isinstance(back, bool) or not isinstance(back, int) or back < 0:
        return _refused(NO_MESSAGE)
    if platform not in CHATS or not session_id:
        return _refused(NO_CHAT)
    try:
        engine = engine or _engine()
        db = engine.acquire()
        try:
            # With what a compaction archived, as the chat draws it: a request still being answered may be there alone.
            rows = db.messages(session_id, limit=MOST, ancestors=False)
            persons = [row["id"] for row in rows if _of_person(row, platform)]
            if back >= len(persons):
                return _refused(NO_MESSAGE)
            row = persons[-1 - back]
            shown = next(each for each in rows if each["id"] == row).get("display_metadata")
            put = (shown if isinstance(shown, dict) else {}).get("reactions") or []
            held = next((each.get("emoji") for each in put if isinstance(each, dict) and each.get("author") == "agent"), None)
        finally:
            engine.release(db)
        if _bare(held or "") != wanted:
            answer = json.loads(engine.react(emoji or "", message_row_id=row))
            if answer.get("success") is not True:
                logger.warning("gtmworks: a reaction was not kept: %s", answer.get("error"))
                return _refused(FAILED)
    except Exception:  # noqa: BLE001 - a reaction never stops the Agent's answer
        logger.warning("gtmworks: a reaction was not kept", exc_info=True)
        return _refused(FAILED)
    return json.dumps({"success": True, "reaction": emoji}, ensure_ascii=False)


def register(ctx) -> None:
    def handler(args, **kwargs):
        session = str(kwargs.get("session_id") or "")
        return react(args, session_id=session, platform=surface.platform_of(session))

    ctx.register_tool(name=TOOL, toolset="gtmworks", schema=SCHEMA, description=SCHEMA["description"], handler=handler)
