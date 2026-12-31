"""What an Agent is told of the place it is read in (Omar, 2026-12-23).

The Engine tells every session what its reader's screen can show, by the session's platform (agent/prompt_builder.py
``PLATFORM_HINTS``). gtmworks's sessions take platforms made for other screens: a private Conversation is ``tui`` and a
Team chat ``cli``, whose hints say that Markdown does not render, that there is no attachment channel, and that a file is
delivered by stating its path. None of it is true in gtmworks, and an Agent that believed it sent people paths they cannot
open. Since Hermes v1.0 a Team chat it makes is ``desktop``, whose hint describes Hermes's own app, and one made before keeps
``cli``: ``chat_of`` reads both as the one chat they are. So the managed configuration replaces those hints with ``HINT`` (scripts/engine-managed.yml, ``platform_hints``),
and this section says what is true, for each kind of session:

- a chat, private or an Agent's Team chat: ``tui`` or ``cli``;
- a Card's run: ``kanban``, for which the Engine has no words of its own;
- a Routine's run: ``cron``, whose own hint stays, being true;
- the Run API's: ``api_server``, whose answers are written in a Plan card's comments;
- a sub-agent: ``subagent``, which nobody reads; it is told its work folder only, as the Engine finds no folder of the
  sandbox on its own disk and so gives it none of its own "WORKSPACE PATH" (agent/subagents/progress.py);
- anywhere else (an outside system's event), nothing.

Each sentence is a promise the pages keep: Markdown is lib/reply-markdown.mjs's, a handed file lib/reply-files.mjs's, a
fenced page, drawing or diagram lib/reply-embeds.mjs's. Change one with the other. It is paid for on every turn, so it
stays short.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

# gtmworks's own repository, where an Agent reports a fault (repository.json, written from lib/repository.json).
REPOSITORY = json.loads((Path(__file__).parent / "repository.json").read_text(encoding="utf-8"))["owner"] + "/gtmworks"

# "gtmworks-chat" sorts before "gtmworks-rule": the Engine renders sections by id, and this one says where the rest hold.
SECTION = "gtmworks-chat"
# What the managed configuration says in place of the Engine's own words on a terminal (tests hold the two together).
HINT = ("You are in gtmworks, not in a terminal. The section \"Where you are\" says what people see here and how a file "
        "reaches them.")

HEAD = "## Where you are\n"
# How a file is handed over, the same words wherever one is read.
FILES = ("write MEDIA: and its full path alone on a line, one line for each, as in MEDIA:/work/{profile}/report.pdf. "
         "It must lie in your own folder or the company's shared folder in /work, and be 25 MB at most; copy it there "
         "first from anywhere else, your attachments folder (what people sent you) included.")
# What a person gives an Agent under Files on its page is put in the Agent's own folder of the work folder
# (lib/agent-files.mjs, library.py), and nothing else said it was there (#5473).
KEPT = ("Files people gave you to keep are in your own folder, /work/{profile}/: look there before saying you do not have "
        "or know something.")
CHAT = (HEAD + "You are in a gtmworks chat, read in a web browser on a computer or phone. Nobody here can open a "
        "path, so a path is never an answer.\n"
        "- Markdown is drawn, tables and code too. A formula or an image linked from the web is not.\n"
        "- Whenever you name an issue, pull request, document, site or other page, make it a Markdown link, never a bare number. Look "
        "up an address you do not know with your tools, or say what it is in words: never guess one.\n"
        "- To hand over a file, image, video or sound, " + FILES + " It arrives as an attachment; images, videos "
        "and sounds show in the chat. Never upload it elsewhere to share it.\n"
        "- " + KEPT + "\n"
        "- A fenced code block marked html, svg or mermaid opens as a page, drawing or diagram: use one for a chart, report "
        "or prototype. It loads nothing from the internet: write everything inside it. Name it after the "
        "mark, as in html title=\"report.html\", and keep the name when you change it.\n"
        "- An html page is drawn in your reply at its own height, on a dark background: color it with "
        "var(--foreground), var(--muted-foreground), var(--accent), var(--border) and var(--card). <button data-hermes-send="
        "\"words\"> on it sends you those words, 500 characters at most, when pressed, as [pressed on ...].\n"
        "- To let the person choose, use the clarify tool: they get buttons.\n"
        "- For a voice note, use gtmworks_voice_note; to react to a message, gtmworks_react.\n"
        "- When a person says gtmworks itself is broken, or asks you to report it, do it yourself: an issue in "
        "{repository} with your github App (open its box if you lack it), then give its link. If an open "
        "issue has the same fault, comment there instead. A fault you meet yourself, say so and offer to report it. "
        "If GitHub refuses, give the person https://github.com/{repository}/issues/new?title=…&body=… filled in and "
        "encoded. The page is public.")
# A Card's file is its own Agent's or the Company's shared folder's, named in a comment or the summary (lib/company-card.mjs
# agentFileAt), or one it hands in.
CARD_RUN = (HEAD + "You are working a Card of the board in gtmworks. People read your summary and comments in its window, in "
            "a web browser, and cannot open a path. To hand over files, list their full paths in the artifacts of "
            "kanban_complete, or, in a comment or the summary, write MEDIA: and its full path alone on a line, one line for "
            "each, from your own folder, /work/{profile}/, or the company's shared folder in /work. 25 MB at most each. " + KEPT)
ROUTINE = (HEAD + "People read this run's result in gtmworks, in a web browser, and nobody there can open a path. To "
           "hand over a file, " + FILES + " " + KEPT)
COMMENT = (HEAD + "People read your answer in gtmworks, in a web browser, as plain words: Markdown is not drawn, nobody can "
           "open a path and no file is attached. " + KEPT)


# Hermes's own words for a sub-agent's folder, which it leaves out over ssh. Outside PLACES: a sub-agent's prompt is new each
# time, so these words renew no open chat's.
SUBAGENT = ("WORKSPACE PATH:\n/work/{profile}\nYour terminal starts in this folder. Use this exact path for local "
            "repository/workdir operations unless the task explicitly says otherwise.")


def chat_of(platform) -> str:
    """The Engine's platform of a session by the one name this plugin knows each of gtmworks's places by: a Team chat is
    ``cli``, and ``desktop`` when Hermes v1 made it (gateway/session_bot.py ``_create_bot_chat``)."""
    platform = str(platform or "")
    return "cli" if platform == "desktop" else platform


PLACES = {"tui": CHAT, "cli": CHAT, "kanban": CARD_RUN, "cron": ROUTINE, "api_server": COMMENT}


def text(platform: str, profile: str) -> str:
    """What a session on this platform is told: nothing for an outside system's event."""
    said = SUBAGENT if platform == "subagent" else PLACES.get(chat_of(platform), "")
    return said.replace("{profile}", profile).replace("{repository}", REPOSITORY)


# Where each turn now running is read, for a tool whose answer depends on it: its session's platform, told by the turn's
# start (``pre_llm_call``) and let go at its end.
_here: dict[str, str] = {}


def began(session_id: str, platform: str) -> None:
    if session_id:
        _here[session_id] = chat_of(platform)


def ended(session_id: str) -> None:
    _here.pop(session_id, None)


def platform_of(session_id: str) -> str:
    return _here.get(session_id, "")


# Hermes's own ``message_agent`` lists its bare root profile, the Engine itself, as a teammate called ``@hermes`` (tools/
# bot_mode_probe.py ``_roster``). It is no Agent of the Company: a message there reached nobody, or came back as a raw
# provider error (ADR 0082). An Agent may message every other profile, as before.
MESSAGE_TOOL = "message_agent"
ENGINE = ("hermes", "default")
NOBODY = ("There is no Agent behind @{name}: it is the software the Agents run on, and nobody reads a message sent to it, so "
          "nothing was sent. Ask one of the company's Agents by its handle in your list of teammates, or ask the person in "
          "this chat. For a technical problem, tell the person in plain words what failed and what they can do next, and offer "
          "to report a fault of gtmworks itself.")


def nobody(args) -> str | None:
    """Why this message is not sent: one of its targets is the Engine itself. None lets it go to Hermes's own checks."""
    if not isinstance(args, dict) or args.get("cancel"):
        return None
    for one in str(args.get("target") or "").split(","):
        name = one.strip().lstrip("@").lower()
        if name in ENGINE:
            return NOBODY.format(name=name)
    return None


def new_exchange(session_id: str) -> None:
    """A person wrote in this Team chat: the count of messages Agents sent each other on the last one starts again. Hermes
    allows an exchange four (agent/bot_chain.py, since v1.1.0) and says a person's message ends it, but takes gtmworks's own,
    which comes through its Run API, for the gateway's: an Agent then asked nobody anything until its chat had been still for
    ten minutes."""
    from agent import bot_chain
    with bot_chain._LOCK:
        bot_chain._CHAINS.pop(session_id, None)


# The Engine reads an ``@file:``, ``@folder:``, ``@git:``, ``@diff`` or ``@staged`` of a message from its own disk by itself
# (agent/context_references.py). What one Agent writes to another is words, as what a person types in a Team chat is
# (lib/reference-text.mjs ``asWords``): an invisible joiner after the "@" keeps it so, and the Agent that reads it opens the
# file with its own tools.
_REFERENCE = re.compile(r"(?<![\w/])@(?=(?:diff|staged)\b|(?:file|folder|git):)", re.ASCII)


def words(args) -> dict:
    """The parts of a message to an Agent that hold such a reference, as words; empty when none does."""
    if not isinstance(args, dict):
        return {}
    plain = {name: _REFERENCE.sub("@\u2060", said) for name, said in args.items() if isinstance(said, str)}
    return {name: said for name, said in plain.items() if said != args[name]}
