"""An Arabic PDF read as it is written.

A PDF keeps where each letter is drawn, and a reader puts them in order. The one Hermes reads a PDF with
(tools/read_extract.py) puts a right-to-left line's numbers in backwards, or its letters, by the program that made the file:
of an Arabic invoice it told the Agent 57.052,1 for 1,250.75, 513 for 315 and 6202/21/42 for 24/12/2026, and nothing said
that any of it was wrong. A phone number, an account and a percentage were turned the same way.

So when ``read_file`` answers for a PDF, poppler's ``pdftotext``, which the work sandbox holds (sandbox/Dockerfile), reads it
again where it lies. If it finds right-to-left letters and the two disagree, the answer is made from its text, in the shape
Hermes gives it and with the same lines asked for. Every other PDF keeps Hermes's own answer, headings and all. Of sixteen
PDFs of one page, in eight fonts from two programs, Hermes had none whole and ``pdftotext`` every number of all
(docs/engine-probes/arabic-pdfs.md).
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

# In many fonts lam and alef are one sign, which pdftotext gives the wrong way round. At the head of a word, after the
# article's own alef and the letters that join it, nothing else is ever written so: "the total" (alef, lam, alef with a hamza
# under it) comes with its second alef before the lam.
ARTICLE = re.compile("(?<![\u0620-\u065f])([\u0648\u0641\u0628\u0643]?)\u0627([\u0622\u0623\u0625])\u0644")
LAM_ALEF = re.compile("\u0644[\u0622\u0623\u0625\u0627]|[\u0622\u0623\u0625\u0627]\u0644")
FIGURE = re.compile(r"\d(?:[\d.,/:٫٬-]*\d)?")
WORD = re.compile("[\u0620-\u065f]{3,}")
PIECES = re.compile("(?:(?<![\u0620-\u065f])[\u0620-\u064a] ){3}")


def lines(text: str) -> list[str] | None:
    """The text of a whole PDF by its lines, as a person reads them, or None when it holds nothing right-to-left.

    ``pdftotext -layout`` gives each run of words in its own reading order, and the runs of a line as they stand on the page
    from its left. On a right-to-left page the first column of a table is then the last of its line, so such a line's runs
    are turned round. A line of Latin letters alone keeps its order."""
    if not RIGHT.search(text):
        return None
    read = []
    for page in text.split("\f"):
        rows = [ARTICLE.sub("\\1\u0627\u0644\\2", MARKS.sub("", NUMBER.sub(r"\3\2\1", row))).strip() for row in page.splitlines()]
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


def _known(words: list[str], among: list[str]) -> bool:
    held = set(among)
    return bool(words) and sum(one in held for one in words) >= 0.9 * len(words)


def agrees(answer: dict, read: list[str]) -> bool:
    """Whether Hermes read what ``pdftotext`` read: every figure and nearly every word it gives is the file's, none of its
    words is in pieces, and, where it gave the whole file, nearly every word of the file is there."""
    shown, whole = re.sub(r"(?m)^\d+\|", "", str(answer.get("content") or "")), "\n".join(read)
    said, there = ([LAM_ALEF.sub("_", one) for one in WORD.findall(text)] for text in (shown, whole))
    return (set(FIGURE.findall(shown)) <= set(FIGURE.findall(whole)) and not PIECES.search(shown) and _known(said, there)
            and (answer.get("truncated") is not False or _known(there, said)))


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
    from terminal_backends.workspace_paths import _resolve_path_for_task
    from terminal_backends.lifecycle import get_active_env
    env = get_active_env(task_id or "default")
    if env is None:
        return None
    file = shlex.quote(str(_resolve_path_for_task(path, task_id or "default")))
    told = env.execute(f"pdftotext -q -layout {file} - 2>/dev/null", timeout=SECONDS)
    read = lines(str(told.get("output") or "")) if told.get("returncode") == 0 else None
    if not read or agrees(answer, read):
        return None
    answer = answered(answer, read, args.get("offset"), args.get("limit"))
    # As Hermes does to every file it reads: a key in it is hidden by the Agent's own setting.
    from agent.redact import redact_sensitive_text
    answer["content"] = redact_sensitive_text(answer["content"], file_read=True)
    return json.dumps(answer, ensure_ascii=False)
