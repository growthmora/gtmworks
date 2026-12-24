"""Where the result of a Routine an Agent sets up in a chat goes (#4658).

Hermes's scheduling tool sends a result to "the chat this job was created from" when the session names one a message can be
pushed to. Neither chat of gtmworks is one for it (tools/cronjob_job_args.py ``_origin_from_env``), so a Routine asked for in a
chat only saved its result, and the tool's answer sent the Agent to Telegram (``_local_delivery_notice``). Two things here, both
with the answers Hermes gives a plugin for this, ``modify`` before the call and a replaced result after it:

- in an Agent's Team chat, that chat is one Hermes does deliver to: its own ``bot-chat``, the profile's Bot Chat, which
  Settings' "Send the result to the team chat" writes too. A Routine made there with no other target goes there;
- a private Conversation has no way in, and the Team chat has other readers, so nothing is sent for the Agent: it is told where
  the result is kept and what it can offer. When the person takes the offer, the Team chat is opened first, since Hermes
  delivers only into one that is there.

A target that was named, `local` included, is the person's or the Agent's own choice and is never changed. A Routine made
anywhere else (a Routine's own run, a sub-agent, a Card's run) is left to Hermes.
"""
from __future__ import annotations

import json
import logging
import re
from collections import OrderedDict

from . import teamchat
from .routine_looks import SCHEDULER
from .routines import TEAM_CHAT

logger = logging.getLogger(__name__)

# The platforms of gtmworks's two chats (surface.PLACES).
PRIVATE, TEAM = "tui", "cli"
# The chat each session's turn is in, kept in the process that runs both the turn and its calls.
_chats: OrderedDict[str, str] = OrderedDict()
MOST = 500
# Hermes's own words on a result nobody is sent, whole: they name other places than gtmworks's.
NOTICE = re.compile(r"\s*This is a local-only cron job: .*?deliver='all'\.", re.S)
IN_TEAM_CHAT = (" Each result arrives in your Team chat as a message, read by everyone on the team who sees you.")
KEPT = (" Its results do not come back to this private chat: each is kept with the Routine, under Routines in your details "
        "beside this chat and in Settings › Recurring tasks. The one chat a result can be sent to is your Team chat, which "
        "everyone on the team who sees you reads: if the person wants that, call this tool again with action \"update\", this job_id "
        "and deliver \"bot-chat\". Tell the person in one sentence where the results will be, and offer that.")

NO_CHAT = ("Your Team chat could not be opened just now, so nothing was changed. Leave deliver out to keep each result with "
           "the Routine, tell the person that, and offer to try the Team chat again later.")


def began(session: str, platform: str) -> None:
    """A turn starts in this session: which chat of gtmworks it is, if it is one."""
    if session and platform in (PRIVATE, TEAM):
        _chats[session] = platform
        _chats.move_to_end(session)
        while len(_chats) > MOST:
            _chats.popitem(last=False)


def _unnamed(deliver) -> bool:
    parts = deliver if isinstance(deliver, list) else str(deliver or "").split(",")
    return all(str(part or "").strip().lower() in ("", "origin") for part in parts)


def sent_to(tool: str, args, session: str) -> dict | None:
    """The call's arguments with this Team chat as the Routine's target, or None to leave the call as it is. An ``update``
    counts only when it asks for the chat it is made in: one that says nothing of the target keeps the Routine's own."""
    if tool != SCHEDULER or not isinstance(args, dict) or _chats.get(session) != TEAM:
        return None
    action = str(args.get("action") or "").strip().lower()
    asked = args.get("deliver") not in (None, "", [])
    if not _unnamed(args.get("deliver")) or not (action == "create" or action == "update" and asked):
        return None
    return {"deliver": TEAM_CHAT}


def not_there(tool: str, args, session: str, profile: str, name) -> str | None:
    """Why this call is not made: it sends results to the Agent's own Team chat from a private Conversation, and that chat is
    neither there nor could be opened. `name()` is the Agent's name, asked for only when the chat is to be made."""
    if tool != SCHEDULER or not isinstance(args, dict) or _chats.get(session) != PRIVATE:
        return None
    asked = args.get("deliver")
    parts = asked if isinstance(asked, list) else str(asked or "").split(",")
    if TEAM_CHAT not in [str(part or "").strip().lower() for part in parts]:
        return None
    return None if teamchat.there(profile) or teamchat.open_chat(profile, name()) else NO_CHAT


def told(tool: str, result, session: str):
    """The tool's answer with what is true in this chat of where the result goes, or None to leave it as it is."""
    chat = _chats.get(session)
    if tool != SCHEDULER or not chat:
        return None
    said = json.loads(result) if isinstance(result, str) else result
    if not isinstance(said, dict) or said.get("success") is not True or not isinstance(said.get("message"), str):
        return None
    targets = [part.strip().lower() for part in str(said.get("deliver") or "").split(",")]
    if NOTICE.search(said["message"]):
        words = NOTICE.sub(KEPT, said["message"], count=1)
    elif TEAM_CHAT in targets:
        words = said["message"] + IN_TEAM_CHAT
    else:
        return None
    return json.dumps({**said, "message": words.strip()}, ensure_ascii=False)
