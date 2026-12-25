"""An Agent told that the Engine gave up on a Task does not promise its person another try (#5018).

The Engine's news of a Task names every failure since the last news, so a Task it gave up on reads "gave up (retries
exhausted), crashed (worker exited); dispatcher will retry" in a Team chat, and as a line for each in a private
Conversation. Agents answered that a retry was coming. The page draws such news as given up alone (lib/kanban-notice.mjs);
here, as the Turn that answers it starts, the Agent is told the same beside the news (Hermes's ``pre_llm_call`` hook adds
it for the model alone).
"""
from __future__ import annotations

import re

# The Engine's two wordings: the gateway's (locales/en.yaml gateway.kanban.wake) and the chat socket's
# (tui_gateway/session_notifications.py _format_kanban_event_text), as presses.TASK_NEWS reads them.
JOINED = re.compile(r"\A\s*\[kanban\] Task (\S+) ([^\n]*)")
LINE = re.compile(r"^✖ (?:\[[^\]\n]*\] )?(?:@\S+ )?Kanban (t_[^\s:]+):? gave up\b", re.M)


def tasks(words: str) -> list[str]:
    """The Tasks a Turn's message says the Engine gave up on, each once; none for a message that is no such news."""
    joined = JOINED.match(words)
    if joined:
        return [joined.group(1)] if "gave up (retries exhausted)" in joined.group(2) else []
    return list(dict.fromkeys(LINE.findall(words)))


def note(words: str) -> str:
    """What the Agent is told as its Turn starts, or nothing."""
    over = tasks(words)
    if not over:
        return ""
    return (f"[From gtmworks: Hermes gave up on {', '.join(over)}. No retry will come, whatever the line above says, so do not "
            "say one will. Read the Task before you answer. If its work was already handed in for review, only the review "
            "failed: the work is there, and a person passes it or sends it back on the Kanban board.]")
