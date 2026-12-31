"""A program an Agent's command left running takes no input in the work sandbox: Hermes starts it there with no pipe to its
input, with ``pty=true`` too, and ``process_manage`` says only to pass input up front. tmux, which the sandbox ships, does
hold a program that is typed into, from one command to the next, so that one refusal says how, on a tmux server of the
Agent's own: a Company's Agents share one sandbox and its user (ADR 0018), and so tmux's default server, where one
Agent's session of a name is another's to type into.

What it leans on, in the pinned Engine: the words of ``tools.process_registry_stdin.stdin_unavailable_error`` for a
process on a non-local backend."""
from __future__ import annotations

import json

REFUSED = "runs on a non-local terminal backend"


def said(result: object, profile: str) -> str | None:
    """The refusal of input to a program left running, saying how to type into one; None for any other answer."""
    try:
        answer = json.loads(result)
        if answer["status"] != "error" or REFUSED not in answer["error"]:
            return None
    except (TypeError, ValueError, KeyError):
        return None
    tmux = f"tmux -L agent-{profile}"
    answer["error"] += (f" To type into a program here, run it in tmux from the terminal: `{tmux} new-session -d -s NAME`, "
                        f"then `{tmux} send-keys -t NAME 'WORDS' Enter` (the command that starts the program, then each "
                        f"answer to it), and `{tmux} capture-pane -p -t NAME` to read what it shows. "
                        f"`{tmux} kill-session -t NAME` ends it.")
    return json.dumps(answer, ensure_ascii=False)
