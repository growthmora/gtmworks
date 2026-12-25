"""An Agent reports a fault of gtmworks on gtmworks's own public repository (Omar, 2026-12-23; #4561, ADR 0083).

It is the Agent's ordinary call of the GitHub App a person connected, with that person's own sign-in: gtmworks holds no key of
GitHub's for it. What gtmworks adds is one check before the call leaves, from the plugin's ``pre_tool_call`` hook, for this one
repository (repository.json, written from lib/repository.mjs):

- nothing private goes on a public page: each piece of text the call sends is asked of gtmworks's server
  (app/api/agent-reports, lib/agent-reports.mjs), which knows the Company's name and its Members' and answers what the text
  holds. A refusal names it, so the Agent writes it again in the same turn. A check that cannot be made is a refusal;
- ``ready-for-agent`` is no label an Agent gives: it starts a build, and a page or a file an Agent read must not.

A new issue has the bug form's parts (.github/ISSUE_TEMPLATE/bug_report.yml): one without them is told them, which costs no
chat a word until then, and the version that runs here is added as gtmworks's own server says it. Reading the repository is
not checked, and neither is any other repository: its issues are the Agent's ordinary work, but for what starts a build of one
(builds.py). The Engine runs this hook for
every path to a tool: a model's own call, one through ``tool_call``, and one from a script (agent/tool_executor.py,
model_tools.py).
"""
from __future__ import annotations

import json
import logging
import os
import re
import urllib.error
import urllib.request

from . import plan
from .surface import REPOSITORY

logger = logging.getLogger(__name__)

# What only reads: GitHub's MCP server names each such tool so (docs/engine-probes/app-box.md, B9).
READS = re.compile(r"^(?:get|list|search)_|_read$")
BUILD_LABEL = "ready-for-agent"
# The bug form's own headings; the version's is filled in here.
PARTS = ("What happened", "Steps to reproduce")
VERSION = "gtmworks version"

NOT_SENT = "Nothing was sent. "
PUBLIC = (NOT_SENT + "This repository is public, and what you wrote holds {found}. Write it again without that, saying what kind "
          "of thing it was instead (\"a Member\", \"the company\"), and send it now.")
KINDS = {"member": "the name of a person here", "company": "the company's name", "address": "this gtmworks's own address",
         "email": "an email address", "phone": "a phone number", "secret": "what looks like a key or a password"}
NO_LABEL = NOT_SENT + "The label \"" + BUILD_LABEL + "\" starts a build, so no report carries it. Send it without that label."
NO_PARTS = (NOT_SENT + "Write the body in English under these headings, then send it: ### What happened (what was done, what was "
            "expected, what was seen instead), ### Steps to reproduce, and ### Screenshots or logs with the error's own text. "
            "The version is added for you.")
UNCHECKED = (NOT_SENT + "gtmworks could not check it for private details just now. Try once more; if it fails again, tell the "
             "person the report was not sent.")


def _texts(value) -> list[str]:
    """Every piece of text in what a call sends, a mapping's names included. A model may write a list as its JSON text, which
    Hermes reads into the list only after this check (model_tools.py coerce_tool_args), so such a text gives what is in it too."""
    if isinstance(value, str):
        try:
            read = json.loads(value) if value.lstrip()[:1] in ("[", "{", '"') else None
        except ValueError:
            read = None
        return [value, *(_texts(read) if read != value else [])]
    if isinstance(value, dict):
        return [text for pair in value.items() for one in pair for text in _texts(one)]
    if isinstance(value, (list, tuple)):
        return [text for one in value for text in _texts(one)]
    return []


def writes_here(tool_name: str, args) -> bool:
    """Whether a call of an App's tool writes on gtmworks's own repository, whatever name the App was given."""
    if not str(tool_name).startswith("mcp__") or not isinstance(args, dict):
        return False
    if READS.search(str(tool_name).rsplit("__", 1)[-1]):
        return False
    named = [f"{str(args.get('owner')).strip()}/{str(args.get('repo')).strip()}",
             *(str(value).strip() for value in args.values() if isinstance(value, str))]
    return any(_ours(one) for one in named)


def _ours(name: str) -> bool:
    return re.sub(r"^https?://(?:www\.)?github\.com/|(?:\.git)?/*$", "", name.lower()) == REPOSITORY.lower()


def only_here(args: dict) -> bool:
    """Whether each repository a call names as its own is gtmworks's: words that hold its name are no such thing, and an issue
    made here may stand under one of another repository (``parent_owner``, ``parent_repo``)."""
    pairs = [[str(args.get(name) or "").strip() for name in names] for names in (("owner", "repo"), ("parent_owner", "parent_repo"))]
    named = [_ours("/".join(pair)) for pair in pairs if any(pair)]
    return bool(named) and all(named)


def _ask(texts: list[str], profile: str) -> dict | None:
    request = urllib.request.Request(
        f"{plan.ADDRESS}/api/agent-reports", data=json.dumps({"texts": texts}, ensure_ascii=False).encode(), method="POST",
        headers={"Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}", "X-Gtmworks-Profile": profile,
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            read = json.loads(response.read() or b"null")
    except (urllib.error.URLError, OSError, ValueError) as error:
        logger.warning("gtmworks: a report was not checked (%s)", type(error).__name__)
        return None
    return read if isinstance(read, dict) and isinstance(read.get("found"), list) else None


def _named(found: list) -> str:
    said = []
    for one in found:
        kind = KINDS.get(str(one.get("kind")), "a private detail") if isinstance(one, dict) else "a private detail"
        words = one.get("words") if isinstance(one, dict) else None
        said.append(f"{kind} (\"{words}\")" if words else kind)
    return ", ".join(said)


def checked(tool_name: str, args, profile: str) -> dict | None:
    """What becomes of a call that writes on gtmworks's own repository: the hook's answer, or None to let it go as it is."""
    if not writes_here(tool_name, args):
        return None
    texts = _texts(args)
    if any(label.strip().lower() == BUILD_LABEL for text in texts for label in text.split(",")):
        return {"action": "block", "message": NO_LABEL}
    body = str(args.get("body") or "")
    tool = str(tool_name).rsplit("__", 1)[-1]
    new = tool == "create_issue" or tool == "issue_write" and str(args.get("method") or "").lower() == "create"
    if new and not all(part.lower() in body.lower() for part in PARTS):
        return {"action": "block", "message": NO_PARTS}
    sent = [text for text in texts if text.lower() not in REPOSITORY.lower().split("/")]
    read = _ask(sent, profile)
    if read is None:
        return {"action": "block", "message": UNCHECKED}
    if read["found"]:
        return {"action": "block", "message": PUBLIC.format(found=_named(read["found"]))}
    if not new:
        return None
    version = read.get("version") if isinstance(read.get("version"), dict) else {}
    return {"action": "modify", "args": {"body": f"{body.rstrip()}\n\n### {VERSION}\n{version.get('name') or 'Built from source'}\n"}}
