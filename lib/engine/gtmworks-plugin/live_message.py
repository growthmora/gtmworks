"""The message a Team chat's Turn is working on stays the one a summary asks for (#5505).

Hermes files what comes on the Run API as its own notification (live_reply.py), and when it writes a summary in the middle of a
Turn it passes over every row with a ``display_kind`` as it looks for the message still owed an answer (session_rules/turns.py
``_is_actionable_user_turn``, agent/context_compressor.py ``_find_inflight_user_task``). The messages of earlier Turns are replayed
without theirs, so it took the one before, already answered, and told the Agent to go on with that one.

Each time the Turn is about to ask the model, its own row in memory is given the same kind in a form that reads as none where Hermes
asks whether there is one. It is still that kind wherever it is compared or written, so the store keeps it, also when a summary writes
the kept rows again. ``docs/engine-probes/team-chat-summary.md`` is the check at each Engine pin bump; when Hermes looks past the kind
itself (NousResearch/hermes-agent pull request 154683), this file goes."""
from __future__ import annotations

import logging

from . import servers

logger = logging.getLogger(__name__)

# What Hermes files a message of the Run API under, and the news that begins a Turn (session_rules/display_kinds.py
# MACHINERY_DISPLAY_KINDS). A row it hides from people stays as it is.
KINDS = frozenset({"internal_notification", "process_complete", "async_delegation_complete"})


class Unseen(str):
    """A kind that is there for whoever reads it, and false to whoever asks only whether there is one."""
    __slots__ = ()

    def __bool__(self) -> bool:
        return False


def owed(history, session: str, platform: str, *, agent_of=servers.agent_of) -> bool:
    """Whether this Turn's own row is now one a summary finds. Earlier rows are left alone, and it never stops the Turn."""
    if platform != "cli" or not session:
        return False
    try:
        own = getattr(agent_of(session), "_current_turn_message_uid", None)
        for row in reversed(history or []) if own else ():
            if isinstance(row, dict) and row.get("role") == "user" and row.get("message_uid") == own:
                if row.get("display_kind") not in KINDS:
                    return False
                row["display_kind"] = Unseen(row["display_kind"])
                return True
    except Exception:  # noqa: BLE001 - the summary then asks for what Hermes finds
        logger.warning("gtmworks: a summary may ask for the message before this one", exc_info=True)
    return False
