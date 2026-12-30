"""An Agent whose work sandbox was away is told that, and not something else.

The sandbox restarts for an update, or when its memory ran out as a whole. Hermes speaks to it over ssh, which ends with 255 and
a line of its own when there is nobody to speak to, and Hermes reads that as an answer from the sandbox:

- A command that was cut half way read as one that ended by itself: ``exit_code`` 255, ``error`` null, beside the first half of
  its output.
- Code read as "Python 3 is not available in the ssh terminal environment. Install Python": Hermes asks whether there is a
  Python, and takes no answer for a no (tools/code_execution_tool.py). The sandbox's image has one.

And one answer that looks the same and is not: a file that is not there, told as "non-image data" by each tool that reads a
picture, a video or a sound out of the sandbox.
"""
from __future__ import annotations

import json

TERMINAL, CODE = "terminal", "execute_code"
# The tools whose files Hermes reads out of the sandbox (tools/image_source.py, the video reader of vision_tools.py).
MEDIA = ("vision_analyze", "video_analyze", "image_generate", "video_generate")
TOOLS = (TERMINAL, CODE, *MEDIA)
LOST = 255
CUT = ("255 is also how a command ends when the connection to the work sandbox is lost under it, or cannot be made, as when the "
       "sandbox restarts. Unless this command answers 255 itself, it was cut: what it printed and made may not be whole, or it did "
       "not start. Look at what is there, then run it again.")
NO_PYTHON = "Python 3 is not available in the ssh terminal environment"
AWAY = ("The work sandbox did not answer, so the code did not run. It may be restarting. Nothing is wrong with the code, and Python "
        "is there: run it again in a minute.")
NO_PICTURE = "sandbox returned non-image data for "
MISSING = "There is no such file in the work sandbox, or it cannot be read: "


def told(tool: str, result: object) -> str | None:
    """The answer with that said, or None to leave it as it is."""
    if tool not in TOOLS or not isinstance(result, str):
        return None
    answer = json.loads(result)
    if not isinstance(answer, dict):
        return None
    error = str(answer.get("error") or "")
    if tool == TERMINAL and answer.get("exit_code") == LOST and not error and not answer.get("exit_code_meaning"):
        answer["exit_code_meaning"] = CUT
    elif tool == CODE and NO_PYTHON in error:
        answer["error"] = AWAY
    elif tool in MEDIA and NO_PICTURE in error:
        named = error.split(NO_PICTURE, 1)[1].rsplit(": ", 1)[0]
        answer["error"] = MISSING + named
        if "analysis" in answer:
            answer["analysis"] = MISSING + named
    else:
        return None
    return json.dumps(answer, ensure_ascii=False)
