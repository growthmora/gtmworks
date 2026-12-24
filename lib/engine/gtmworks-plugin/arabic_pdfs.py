"""An Arabic PDF read as it is written.

A PDF keeps where each letter is drawn, and a reader puts them in order. The one Hermes reads a PDF with
(tools/read_extract.py) puts a right-to-left line's numbers in backwards, or its letters, by the program that made the file:
of an Arabic invoice it told the Agent 57.052,1 for 1,250.75, 513 for 315 and 6202/21/42 for 24/12/2026, and nothing said
that any of it was wrong. A phone number, an account and a percentage were turned the same way.

So when ``read_file`` answers for a PDF, poppler's ``pdftotext``, which the work sandbox holds (sandbox/Dockerfile), reads it
again where it lies. If it finds right-to-left letters, the answer is made from that text, in the shape Hermes gives it and
with the same lines asked for. Any other PDF keeps Hermes's own answer, headings and all.
"""
from __future__ import annotations

import json
import re
import shlex

TOOL = "read_file"
SECONDS = 20
# Hermes's own bounds for a read (tools/file_operations_common.py, tools/file_tools.py).
MOST_LINES, MOST_CHARACTERS = 2000, 100_000
RIGHT = re.compile("[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]")
LATIN = re.compile("[A-Za-z\u00c0-\u024f]")
# What pdftotext writes around a run of the other direction: a mark for a screen, not a part of the text.
MARKS = re.compile("[\u200e\u200f\u202a-\u202e\u2066-\u2069]")
# A number inside a right-to-left line is written with the space on its left first, which is the space after it.
NUMBER = re.compile("\u202a( *)([^\u202c]*?)( *)\u202c")


def lines(text: str) -> list[str] | None:
    """The text of a whole PDF by its lines, as a person reads them, or None when it holds nothing right-to-left.

    ``pdftotext -layout`` gives each run of words in its own reading order, and the runs of a line as they stand on the page
    from its left. On a right-to-left page the first column of a table is then the last of its line, so such a line's runs
    are turned round. A line of Latin letters alone keeps its order."""
    if not RIGHT.search(text):
        return None
    read = []
    for page in text.split("\f"):
        rows = [MARKS.sub("", NUMBER.sub(r"\3\2\1", row)).strip() for row in page.splitlines()]
        lettered = [row for row in rows if RIGHT.search(row) or LATIN.search(row)]
        right = 2 * sum(1 for row in lettered if RIGHT.search(row)) > len(lettered)
        for row in rows:
            runs = re.split(r" {2,}", row)
            if RIGHT.search(row) or right and not LATIN.search(row):
                runs.reverse()
            # One empty line is enough to say that two parts stand apart.
            if row or read and read[-1]:
                read.append("   ".join(runs))
    while read and not read[-1]:
        read.pop()
    return read


def _whole(value, otherwise: int) -> int:
    try:
        return max(1, int(value))
    except (TypeError, ValueError):
        return otherwise


def answered(answer: dict, read: list[str], offset, limit) -> dict:
    """Hermes's answer with these lines in it: as many as were asked for and fit, and where to go on."""
    first, most = _whole(offset, 1), min(_whole(limit, MOST_LINES), MOST_LINES)
    shown, size = [], 0
    for number, line in enumerate(read[first - 1:first - 1 + most], first):
        size += len(line) + 1
        if shown and size > MOST_CHARACTERS:
            break
        shown.append(f"{number}|{line}")
    end = first - 1 + len(shown)
    kept = {key: value for key, value in answer.items() if key not in ("hint", "next_offset")}
    more = {"hint": f"Use offset={end + 1} to continue reading (showing {first}-{end} of {len(read)} lines)",
            "next_offset": end + 1} if end < len(read) else {}
    return {**kept, "content": "\n".join(shown), "total_lines": len(read), "truncated": bool(more), **more}


def reread(args, result, task_id: str) -> str | None:
    """The tool's answer made again for a right-to-left PDF, or None to leave it as Hermes gave it."""
    path = args.get("path") if isinstance(args, dict) else None
    if not isinstance(path, str) or not path.strip().lower().endswith(".pdf"):
        return None
    answer = json.loads(result) if isinstance(result, str) else result
    if not isinstance(answer, dict) or answer.get("extracted_document") is not True:
        return None
    from tools.file_tools_paths import _resolve_path_for_task
    from tools.terminal_tool_lifecycle import get_active_env
    env = get_active_env(task_id or "default")
    if env is None:
        return None
    file = shlex.quote(str(_resolve_path_for_task(path, task_id or "default")))
    told = env.execute(f"pdftotext -q -layout {file} - 2>/dev/null", timeout=SECONDS)
    read = lines(str(told.get("output") or "")) if told.get("returncode") == 0 else None
    if not read:
        return None
    answer = answered(answer, read, args.get("offset"), args.get("limit"))
    # As Hermes does to every file it reads: a key in it is hidden by the Agent's own setting.
    from agent.redact import redact_sensitive_text
    answer["content"] = redact_sensitive_text(answer["content"], file_read=True)
    return json.dumps(answer, ensure_ascii=False)
