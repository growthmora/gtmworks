"""A Team chat's reply is seen while it is written.

gtmworks sends a Team chat's message on the Run API, and Hermes files whatever comes that way as its own notification (the row's
``internal_notification``). Since v1.0 it holds back the reply to one until the turn has ended, as the Agent may answer it with a
marker that says nothing is to be shown (gateway/run_turn_runner.py ``hold_silence_reply``), so a person read "Thinking…" and then
the whole answer at once. Hermes has no way to say of a Run that a person waits for its reply; the hold is a field of the Agent at
work, read at every word, and this lets go of it as the turn starts when the message has gtmworks's head on it, a person's or
another Agent's. A Routine's result, a finished Task's news and whatever else Hermes writes there itself stays held.
``docs/engine-probes/team-chat-viewer.md`` question 1 is the check at each Engine pin bump."""
from __future__ import annotations

import logging
import re

from . import servers

logger = logging.getLogger(__name__)

# The head gtmworks puts over a Team chat's message (lib/team-chat.ts personHead), after the lines naming its files.
HEAD = re.compile(r"\A(?:(?:@file:[^\n]+\n)+\n)?Message from [^:\n]+: ?")


def _said(message) -> str:
    if isinstance(message, list):
        return "\n".join(str(part.get("text") or "") for part in message if isinstance(part, dict))
    return str(message or "")


def let_go(message, session: str, platform: str, *, agent_of=servers.agent_of) -> bool:
    """Whether a held reply of this turn is now written where its readers see it. It never stops the turn."""
    if platform != "cli" or not session or not HEAD.match(_said(message)):
        return False
    try:
        agent = agent_of(session)
        if getattr(agent, "_hold_silence_reply", None) is not True:
            return False
        agent._hold_silence_reply = False
        return True
    except Exception:  # noqa: BLE001 - the reply is then read whole when it ends
        logger.warning("gtmworks: a Team chat's reply is held until it ends", exc_info=True)
        return False
