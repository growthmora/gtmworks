"""Who wrote the message a Team chat's turn answers, and the Administrator's mark that turn acts under (#4607, ADR 0085).

A Team chat is one session for everyone, so a mark on the session (marks.py) would give an Administrator's right to whoever
writes next. So the right is the message's. gtmworks's server marks the one message it is about to send for an Administrator,
under a key of its own, and sends the message with Hermes's own ``author`` field (``POST /v1/runs``), whose id names the person
and that key. Hermes keeps the author with the queued message and hands it to the turn that message starts, and to no other: a
message another person sent, a Routine, another Agent's message and a turn that starts by itself each carry their own or none.

A team tool acts only when three things agree at the moment it is called:
- the author Hermes holds for the work running now (``gateway.session_ingress.admission_author``);
- the author the plugin kept when this session's turn began (``pre_llm_call``, removals.began), which a sub-agent, whose
  session is another, does not have;
- the mark gtmworks wrote for that very message, still live and of that person.

A turn a press on an Agent's page started has none, whoever pressed (presses.py, ADR 0086): its words are an Agent's.

A private Conversation's mark is its session's, and marks.read gives it only to a Turn a person's own message started.

Anything missing is a refusal. The words "Message from ..." in the text are never read.
"""
from __future__ import annotations

import re

from . import marks, presses, removals

# gtmworks:<person>:<the message's key>, as lib/team-chat.ts writes it: only a holder of the Engine's key can send an author.
AUTHOR = re.compile(r"^gtmworks:([0-9a-f-]{36}):([0-9a-f-]{36})$")
# A Team chat's turn (surface.py): the only platform whose session several people write in.
PLATFORM = "cli"


def now() -> str:
    """The id of the author of the work running now, when gtmworks wrote it for a person; else nothing."""
    from gateway.session_ingress import admission_author
    author = admission_author.get()
    if not isinstance(author, dict) or author.get("is_bot"):
        return ""
    found = str(author.get("id") or "")
    return found if AUTHOR.match(found) else ""


def named() -> bool:
    """Whether the work running now has an author at all: a person's, another Agent's, or anybody's."""
    from gateway.session_ingress import admission_author
    return isinstance(admission_author.get(), dict)


def key(message: str) -> str:
    """The name a message's mark is kept under, which no session of the Engine's has."""
    return f"team-chat:{message}"


def mark(session_id: str) -> dict | None:
    """The live mark a call in this session acts under: the session's own, a private Conversation's, or in a Team chat the
    one of the message this turn answers. None is no right."""
    own = marks.read(session_id)
    if own:
        return own
    try:
        if presses.started(session_id) == presses.PRESS:
            return None
        writer = (removals.turn(session_id) or {}).get("writer") or ""
        if not writer or writer != now():
            return None
        person, message = AUTHOR.match(writer).groups()
        found = marks.held(key(message))
        return found if found and found["person"] == person else None
    except Exception:  # noqa: BLE001 - what cannot be proved gives no right
        return None
