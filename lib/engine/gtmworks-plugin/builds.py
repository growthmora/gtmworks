"""A person's press before an Agent starts a build (#5027, spec #4917, ADR 0089).

In the way of working gtmworks's skills teach, the label ``ready-for-agent`` on a GitHub issue starts a build with no person in
between, and an Agent reads pages and issues that strangers wrote. So a call of the GitHub App that starts a build, or changes
what one is built from, waits for a person's "Allow once": Hermes's own Permission request, raised by the plugin's
``pre_tool_call`` hook (``approve``), which gtmworks draws and answers in a private Conversation and in a Team chat. Everything
else on an issue is the Agent's ordinary work, asked of nobody. gtmworks's own repository keeps its own rule and comes first
(reports.py).

- **asks**: the label put on an issue; on an issue that has it, its title or body changed, a comment written or changed, a
  sub-issue added or removed, and opening it again; an issue handed to a coding agent on GitHub;
- **refused**, with what to do instead: the label (or a coding agent) on an issue as it is made, one call that would need two
  answers, the label itself made, renamed or deleted, and whatever asks where no person can answer;
- **goes**: everything else, the label taken off and the issue closed included.

The issue is read first through the same App, with no model, by the handler the Engine itself calls the App's tools with. One
that cannot be read, or that the call does not name, is taken as one that has the label; with no title there is nothing to ask
a person about, so the call is refused.

Hermes's gate alone is not enough (docs/engine-probes/plugin-approval.md, B1 to B8): it lets a plugin's request through with
nobody asked when approvals are off, and in a Routine whose risky steps are set to run. So who can answer is settled here,
before the gate is asked. What the Engine says of the turn is read from its own modules; anything of it that cannot be read is
a refusal (``__init__`` answers UNCHECKED).

A Team chat's prompt reaches gtmworks's server without its rule key, so the mark a build request is known by stands at the
start of its words, and the server reads the act, the issue and its title from their three lines (lib/asked-build.mjs).
"""
from __future__ import annotations

import contextvars
import json
import logging
import re
import threading
import unicodedata
import uuid

from . import apps
from .reports import BUILD_LABEL, NOT_SENT, READS, _texts
from .surface import chat_of

logger = logging.getLogger(__name__)

# The first line of a build request's words, before the act: lib/asked-build.mjs reads the same.
MARK = "gtmworks build: "
# How long the App may take to say what an issue is. The Engine gives a hook 30 seconds (plugins.hook_callback_timeout) and
# then blocks every tool for a while, so it is well under it, two reads included.
READ_SECONDS = 10.0
# How many pages of an issue's comments are looked through for the one a call changes.
COMMENT_PAGES = 3

# GitHub's tools that change what a build is made from, by what each does to the issue it names (github/github-mcp-server, and
# the names its earlier versions had). A call that names the label or a coding agent is read whatever tool it is.
WORDS = {"issue_write", "update_issue", "update_issue_title", "update_issue_body", "issue_artifact_write"}
COMMENT = {"add_issue_comment"}
CHANGED_COMMENT = {"update_issue_comment", "edit_issue_comment", "delete_issue_comment", "hide_issue_comment",
                   "unhide_issue_comment"}
SUB_ISSUE = {"sub_issue_write", "add_sub_issue", "remove_sub_issue"}
STATE = {"issue_write", "update_issue", "update_issue_state", "update_issue_status"}
NEW = {"issue_write", "create_issue"}
CODING_AGENT = {"assign_copilot_to_issue", "assign_copilot_to_issue_with_intent", "create_pull_request_with_copilot"}
LABELLING = {"issue_write", "create_issue", "update_issue", "update_issue_labels", "add_issue_labels"}
LABEL_ITSELF = {"label_write", "create_label", "update_label", "delete_label"}
KNOWN = sorted(WORDS | COMMENT | CHANGED_COMMENT | SUB_ISSUE | STATE | NEW | CODING_AGENT | LABELLING | LABEL_ITSELF
               | {"update_issue_assignees"})
CLOSING = {"closed", "done", "not planned", "duplicate"}

ASK = "then ask for the build in a call of its own: it waits for an Administrator's press in this chat."
MADE_WITH = (NOT_SENT + "Make the issue first, without the label \"" + BUILD_LABEL + "\" and with no coding agent on it, "
             "and " + ASK)
ONE_THING = (NOT_SENT + "This call does more than one thing a person must allow. Send each in a call of its own: change the "
             "issue's words first, " + ASK)
LABEL_KEPT = (NOT_SENT + "The label \"" + BUILD_LABEL + "\" starts builds, so it is not made, renamed or deleted from here: that could "
              "start or lose many at once. Ask a person to do it on GitHub.")
UNREAD = (NOT_SENT + "The issue could not be read, so no person can be told what this would start. Name it by owner, repo and "
          "issue_number and try once more; if it fails again, tell the person which issue waits.")
WHICH_COMMENT = (NOT_SENT + "It is not known which issue this comment is on. Send the call again with that issue's issue_number too, or "
                 "add a new comment to the issue instead.")
NOT_AN_ISSUE = (NOT_SENT + "Work for a coding agent starts from an issue a person can open. Open an issue for it, " + ASK)
NOBODY = (NOT_SENT + "This would start or change a build, and nobody can allow it here: it is allowed only by an "
          "Administrator, in a chat. Leave the issue as it is, and say which issue waits.")
HELPER = (NOT_SENT + "This would start or change a build, and a helper cannot ask for that. End with which issue waits and "
          "what for; the Agent that gave you this work asks for it in its chat.")
OFF = (NOT_SENT + "A build is started only on a person's press, and approvals are off here, so nobody would be asked. Ask an Administrator "
       "to set approvals.mode (\"How it asks before a risky step\" in this Agent's settings) to manual or smart, then ask again.")
PREAPPROVED = (NOT_SENT + "A build is started only on a person's press, and this chat runs only what was allowed before "
               "(/approvals preapproved), so nobody would be asked. Ask an Administrator to end that with /approvals manual, or ask in "
               "another chat.")
UNKNOWN_MODE = (NOT_SENT + "A build is started only on a person's press, and approvals.mode is set to \"{mode}\", which gtmworks does "
                "not know. Ask an Administrator to set it (\"How it asks before a risky step\" in this Agent's settings) to manual or "
                "smart, then ask again.")
UNCHECKED = (NOT_SENT + "gtmworks could not check whether this would start a build just now. Try once more; if it fails again, "
             "tell the person which issue waits.")

# What an Agent with the GitHub App is told, in a chat a person reads, after surface.CHAT's own lines.
TOLD = ("\n- Work for a coding agent goes on GitHub as issues: open one and edit it freely. The label " + BUILD_LABEL + " starts "
        "its build, so ask for it last, in a call of its own, one issue at a time: the call waits here for an Administrator's "
        "press. So does a change, a comment or a reopening once an issue has the label. If it is refused or nobody answers, "
        "nothing was built: say which issue waits, and ask again only when told to.")


def is_github(name, entry) -> bool:
    """Whether an App of a profile is GitHub's, whatever name it was given: by where its entry reaches it."""
    if not isinstance(entry, dict):
        return False
    return "github" in json.dumps([name, entry.get("url"), entry.get("command"), entry.get("args")], default=str).lower()


def _github(home) -> list[str]:
    return [str(name) for name, entry in apps._servers(apps._read_config(home)).items() if is_github(name, entry)]


def has_github(home) -> bool:
    """Whether a profile has the GitHub App, switched on."""
    held = set(apps.held(home))
    return any(name in held for name in _github(home))


def _called(tool_name: str, home) -> tuple[str, str] | None:
    """The App and the tool a call names, when the App is GitHub's. The Engine cuts a long name and ends it with a sum of the
    whole (tools/mcp/schema.py), so a tool of KNOWN is also looked for by the name the Engine would give it."""
    from tools.mcp.schema import mcp_prefixed_tool_name
    for server in _github(home):
        for tool in KNOWN:
            if mcp_prefixed_tool_name(server, tool) == tool_name:
                return server, tool
        prefix = mcp_prefixed_tool_name(server, "")
        if tool_name.startswith(prefix):
            return server, tool_name[len(prefix):]
    return None


def _starts_a_build(value) -> bool:
    return any(label.strip().casefold() == BUILD_LABEL for text in _texts(value) for label in text.split(","))


def _coding_agent(value) -> bool:
    """Whether a call's assignees hold a coding agent of GitHub's: Copilot, or any other of its Apps (``…[bot]``)."""
    names = [name.strip().lstrip("@").casefold() for text in _texts(value) for name in text.split(",")]
    return any(name.startswith("copilot") or name.endswith("[bot]") for name in names)


def _named(args: dict, owner="owner", repo="repo", number="issue_number") -> dict | None:
    """The issue a call names, or None. GitHub's own names, and nothing guessed from others."""
    owner, repo = str(args.get(owner) or "").strip(), str(args.get(repo) or "").strip()
    try:
        number = int(str(args.get(number)).strip().lstrip("#").removesuffix(".0"))
    except ValueError:
        return None
    if number < 1 or not all(re.fullmatch(r"[A-Za-z0-9._-]{1,100}", one) for one in (owner, repo)):
        return None
    return {"owner": owner, "repo": repo, "issue_number": number}


def _bodies(said) -> list:
    """What an App's answer holds, however it is wrapped: the handler's own JSON text, its text or structured part, and one
    level inside that."""
    found, left = [], [said]
    for _ in range(4):
        opened = []
        for one in left:
            if isinstance(one, str):
                try:
                    one = json.loads(one)
                except ValueError:
                    continue
            found.append(one)
            if isinstance(one, dict) and "error" not in one:
                opened += [one[key] for key in ("structuredContent", "result", "issue", "comments", "items") if key in one]
        left = opened
    return found


def _read(server: str, arguments: dict, tools=("issue_read", "get_issue")) -> list:
    """The App's own answer to a read, with no model: the Engine's handler of that tool, given READ_SECONDS."""
    from tools.mcp.schema import mcp_prefixed_tool_name
    from tools.registry import registry
    entry = next((found for found in (registry.get_entry(mcp_prefixed_tool_name(server, tool)) for tool in tools) if found), None)
    if entry is None:
        return []
    said: list = []
    context = contextvars.copy_context()

    def call():
        try:
            said.append(context.run(entry.handler, arguments))
        except Exception:  # noqa: BLE001 - an issue that could not be read is taken as one that has the label
            logger.warning("gtmworks: a GitHub issue was not read", exc_info=True)

    thread = threading.Thread(target=call, daemon=True)
    thread.start()
    thread.join(READ_SECONDS)
    return _bodies(said[0]) if said else []


def _issue(server: str, named: dict) -> dict | None:
    """The issue's title, whether it has the label (None when that is not said) and whether it is open; None when it could
    not be read. GitHub's server leaves ``labels`` out of an issue with none (MinimalIssue), so an issue whose state it gives
    and whose labels it does not has none."""
    for one in _read(server, {"method": "get", **named}):
        if isinstance(one, dict) and isinstance(one.get("title"), str) and _line(one["title"]) \
                and one.get("number", named["issue_number"]) == named["issue_number"]:
            labels = one.get("labels")
            known = isinstance(labels, (list, dict)) or labels is None and isinstance(one.get("state"), str)
            return {"title": _line(one["title"]), "labelled": _starts_a_build(labels or []) if known else None,
                    "open": str(one.get("state") or "").lower() == "open"}
    return None


def _on_issue(server: str, named: dict, comment) -> bool:
    """Whether a comment is one of the issue's, so a call cannot name another issue than the one it changes."""
    for page in range(1, COMMENT_PAGES + 1):
        lists = [one for one in _read(server, {"method": "get_comments", **named, "page": page, "perPage": 100}, ("issue_read",))
                 if isinstance(one, list)]
        if any(isinstance(row, dict) and str(row.get("id")) == str(comment) for one in lists for row in one):
            return True
        if not any(len(one) >= 100 for one in lists):
            return False
    return False


def _line(title: str) -> str:
    """A title as one line of plain words: no line break and no mark that turns the direction of what follows."""
    kept = "".join(" " if unicodedata.category(one) in ("Cc", "Zl", "Zp") else one for one in title
                   if one not in "\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
    return " ".join(kept.split())[:256]


def nobody() -> str | None:
    """Why no person would be asked in the turn this call came from, or None where one would. The Engine's own word on each:
    the running Agent's platform, what it holds unattended, and how approvals stand (docs/engine-probes/plugin-approval.md)."""
    from agent.subagent_lifecycle import get_active_subagent_parent
    from approval import context, gate, preapproved
    place = chat_of(getattr(get_active_subagent_parent(), "platform", ""))
    if place == "subagent":
        return HELPER
    if place not in ("tui", "cli") or gate._unattended_contexts():
        return NOBODY
    if preapproved.is_active(context.get_current_session_key("")):
        return PREAPPROVED
    mode, written = context._get_approval_mode(), context._get_approval_config().get("mode")
    if gate._bypass_honoured(mode) or mode == "off":
        return OFF
    if mode not in ("manual", "smart") or written is not None and str(written).strip().lower() not in ("manual", "smart", ""):
        return UNKNOWN_MODE.format(mode=_line(str(written)))
    return None


def _given(args: dict, *names) -> bool:
    return any(args.get(name) is not None for name in names)


def _acts(tool: str, args: dict, issue: dict | None, new: bool) -> list[str]:
    """What a call would do that a person must allow, on the issue as it was read (None: not read, taken as one that has the
    label)."""
    labelled = issue is None or issue["labelled"] is not False
    method = str(args.get("method") or "").strip().lower()
    acts = []
    puts = tool in LABELLING or not tool.startswith(("remove", "delete"))
    if puts and _starts_a_build([args.get("labels"), args.get("label")]) and not (issue and issue["labelled"]):
        acts.append("label")
    if tool in CODING_AGENT or _coding_agent([args.get("assignees"), args.get("assignee")]):
        acts.append("coding-agent")
    # The label in the call that changes the words would clear them unread, on an issue that has no label yet too.
    if not new and tool in WORDS and _given(args, "title", "body", "name") and (labelled or "label" in acts):
        acts.append("words")
    if labelled:
        if tool in COMMENT and _given(args, "body") or tool in CHANGED_COMMENT:
            acts.append("comment")
        if tool in SUB_ISSUE and method != "reprioritize" or new and _given(args, "parent_issue_number"):
            acts.append("sub-issue")
        to = str(args.get("status") if tool == "update_issue_status" else args.get("state") or "").strip().lower().replace("_", " ")
        if not new and tool in STATE and to and to not in CLOSING and not (issue and issue["open"]):
            acts.append("reopen")
    return acts


def could_be_one(tool_name: str) -> bool:
    """Whether a call that could not be checked is refused: a tool of KNOWN, or one whose name the Engine cut."""
    return tool_name.rsplit("__", 1)[-1] in KNOWN or len(tool_name) >= 64


def _refuse(words: str) -> dict:
    return {"action": "block", "message": words}


def checked(tool_name: str, args, home) -> dict | None:
    """What becomes of a call of an App's tool: the hook's answer (a refusal, or Hermes's own question to a person), or None to
    let it go as it is."""
    if not str(tool_name).startswith("mcp__") or not isinstance(args, dict) or READS.search(str(tool_name).rsplit("__", 1)[-1]):
        return None
    called = _called(str(tool_name), home)
    if called is None or READS.search(called[1]):
        return None
    server, tool = called
    if tool in LABEL_ITSELF:
        return _refuse(LABEL_KEPT) if _starts_a_build([args.get("name"), args.get("new_name"), args.get("label")]) else None
    new = tool in NEW and (tool == "create_issue" or str(args.get("method") or "").strip().lower() != "update")
    # What the call could need a person for, on an issue that has the label: nothing, and the issue is not read.
    could = _acts(tool, args, None, new)
    if not could:
        return None
    if new and ("label" in could or "coding-agent" in could):
        return _refuse(MADE_WITH)
    if new:
        within = "parent_owner" if args.get("parent_owner") or args.get("parent_repo") else "owner"
        named = _named(args, within, within.replace("owner", "repo"), "parent_issue_number")
    else:
        named = _named(args)
    if named is None:
        return _refuse(NOT_AN_ISSUE if "coding-agent" in could else WHICH_COMMENT if tool in CHANGED_COMMENT else UNREAD)
    issue = _issue(server, named)
    if issue is None:
        return _refuse(UNREAD)
    if tool in CHANGED_COMMENT and not _on_issue(server, named, args.get("comment_id")):
        return _refuse(WHICH_COMMENT)
    acts = _acts(tool, args, issue, new)
    if not acts:
        return None
    if len(acts) > 1:
        return _refuse(ONE_THING)
    refused = nobody()
    if refused:
        return _refuse(refused)
    return {"action": "approve", "rule_key": f"gtmworks-build:{uuid.uuid4()}",
            "message": f"{MARK}{acts[0]}\n{named['owner']}/{named['repo']}#{named['issue_number']}\n{issue['title']}"}
