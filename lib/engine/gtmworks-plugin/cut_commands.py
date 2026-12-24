"""A command that was cut half way says so.

When the connection to the work sandbox is lost under a command (the sandbox restarts for an update, or runs out of memory as
a whole), ssh ends with 255 and nothing more. Hermes passes that on as the command's own end: `exit_code` 255, `error` null.
An Agent cannot tell a render that failed from one that was cut, and reads what there is of its output as the whole.
"""
from __future__ import annotations

import json

TOOL = "terminal"
CUT = 255
NOTE = ("255 is also how a command ends when the connection to the work sandbox is lost under it, as when the sandbox restarts. "
        "Unless this command answers 255 itself, it was cut half way: what it printed and made may not be whole. Look at what is "
        "there, then run it again.")


def told(tool: str, result: object) -> str | None:
    """The answer with that said, or None to leave it as it is."""
    if tool != TOOL or not isinstance(result, str):
        return None
    answer = json.loads(result)
    if not isinstance(answer, dict) or answer.get("exit_code") != CUT or answer.get("error") or answer.get("exit_code_meaning"):
        return None
    return json.dumps({**answer, "exit_code_meaning": NOTE}, ensure_ascii=False)
