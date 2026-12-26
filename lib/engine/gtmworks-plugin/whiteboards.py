"""The Company's whiteboards as an Agent's tools (#5051, ADR 0092): list them, read one, make one, change one, on every Agent's
profile, in any Run.

Each tool calls gtmworks's route (app/api/agent-whiteboards, lib/whiteboards/agent.mjs) with the Company's one key, the profile it
runs in, and whose message the Turn answers (askers.py). gtmworks does what that person may do, by the page's own rules; nothing
of a board is kept here. Sharing a board and deleting one for good are a person's own to do.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import urllib.error
import urllib.request

from . import askers, board, generated, library, plan, recall

KEY = board.KEY
# How long a work folder may take to answer, in seconds.
WAIT = 20
# The largest image a board takes, as a chat does (lib/attachments.mjs maxBytes).
LARGEST = 20 * 1024 * 1024
KINDS = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}
WHERE = "The person does that on the board's own page: its Share button, or its menu in Work, Whiteboards."
# What a refusal means, said so the Agent can say it.
REASONS = {
    "whiteboardNotFound": "That board is not there, or the person you are answering may not see it. whiteboard_list names those you may use.",
    "whiteboardReadOnly": "The person you are answering may read boards and not change them.",
    "whiteboardNobody": "gtmworks cannot tell whose message this answers, so no board is open to you here.",
    "whiteboardNotAsked": "gtmworks cannot tell whose this board would be: no one person's message alone started this turn. Say so, and make it when one of them asks in a new message.",
    "whiteboardNotAnAgent": "gtmworks does not know this profile as an Agent.",
    "whiteboardArchived": "The board is archived. A person restores it in Work, Whiteboards.",
    "whiteboardFull": "The board holds as much as it can.",
    "whiteboardInvalid": "gtmworks could not take this change.",
    "nothingToDo": "Give at least one act that changes something, and at most 200.",
    "tooMuch": "That is too much for one call. Send it in smaller parts.",
    "keyInvalid": "A key is 8 to 100 letters, digits, dots, dashes or colons.",
    "gone": "It is not on the board any more; somebody deleted it. Read the board again.",
    "unclear": "More than one thing begins with that id. Read the board again for longer ids.",
    "noId": "It names nothing: give an id, a ref or root.",
    "beingWritten": "A person is writing in it now. Leave it, and tell them what you would have changed.",
    "unknownAct": "There is no such act. Sharing, making private and deleting a board are the person's: " + WHERE,
    "notANode": "Only a node of the mind map has nodes under it.",
    "notAFrame": "That is not a frame.",
    "noWords": "It needs words.",
    "noteLong": "A node's note holds 10,000 characters. Shorten it, or give a part of it a node of its own.",
    "linkInvalid": "The link is no web address.",
    "colorInvalid": "The colors are red, orange, yellow, green, teal, blue, purple and pink, or none.",
    "levelInvalid": "The levels are goal, strategy, decision and work, or none, and only a node has one.",
    "shapeInvalid": "The shapes are rectangle, rounded, circle and diamond.",
    "kindInvalid": "The kinds are node, note, shape, text, frame, image and arrow.",
    "imageInvalid": "Give an image's file: PNG, JPEG, GIF or WebP in the work folder, 10 MB at most.",
    "whiteboardImageInvalid": "That file is no PNG, JPEG, GIF or WebP image.",
    "arrowInvalid": "An arrow goes from one thing to another, and not to an arrow.",
    "arrowFollows": "An arrow is where its two ends are.",
    "rootStays": "The central topic stays where it is, and is not deleted.",
    "underItself": "A node does not go under itself.",
    "noPlace": "Say where: x and y, or in, a frame.",
    "notBeside": "before and after name a node under the same one.",
    "nothingToFold": "It has nothing under it to fold.",
}


def _said(reason, status=None) -> str:
    return REASONS.get(reason) or f"gtmworks refused this ({reason or status})."


def _call(call: str, ask: dict, kwargs: dict, data: bytes | None = None):
    """One call of gtmworks's route: its status and its JSON. ``data``: an image's bytes, what is asked beside them."""
    session = str(kwargs.get("session_id") or "")
    asked = askers.asking(recall.goes_on_from(session))
    # A Run whose Turn was not seen to begin has its own session for a turn.
    body = json.dumps({"call": call, "ask": ask, "by": asked["by"], "turn": asked["turn"] or session or "run"}, ensure_ascii=False).encode()
    headers = {"Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}", "X-Gtmworks-Profile": board._profile(),
               "Content-Type": "application/json"}
    if data is not None:
        headers.update({"X-Gtmworks-Whiteboard": base64.urlsafe_b64encode(body).decode().rstrip("="), "Content-Type": "application/octet-stream"})
    request = urllib.request.Request(f"{plan.ADDRESS}/api/agent-whiteboards", data=body if data is None else data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"null")
        except ValueError:
            return error.code, None
    except (urllib.error.URLError, OSError, ValueError):
        return None, None


def _told(status, read, **more) -> str:
    if status is None or status >= 500 or not isinstance(read, dict):
        return board._answer(False, error=plan.UNREACHABLE)
    if status >= 400:
        return board._answer(False, error=_said(read.get("error"), status), reason=read.get("error") or status)
    if read.get("refused"):
        read["refused"] = [{**one, "why": _said(one.get("reason"))} for one in read["refused"]]
    if read.get("repeated"):
        read["note"] = "This very change was made already and is not made twice. To make it again, give another key."
    # The board the reply draws as a card in the chat (lib/engine/sessions.mjs, boardDrawn).
    head = read.get("board")
    return board._answer(True, **({"whiteboard": head["id"]} if isinstance(head, dict) and more.pop("card", False) else {}), **read, **more)


def _key(args: dict, kwargs: dict, *parts) -> str:
    """The key a change happens once for: the Agent's own, or one of its Turn and what it asked."""
    given = args.get("key")
    if given not in (None, ""):
        return str(given)[:100] if KEY.match(str(given)[:100]) else ""
    asked = json.dumps([str(kwargs.get("session_id") or ""), str(kwargs.get("turn_id") or ""), *parts], ensure_ascii=False, sort_keys=True)
    return "auto:" + hashlib.sha256(asked.encode()).hexdigest()[:48]


def _acts(args: dict, kwargs: dict, on: str):
    """The acts as gtmworks takes them: an image's file sent to the board first, and named by its id."""
    acts = []
    for at, act in enumerate(args.get("acts") or []):
        if isinstance(act, dict) and act.get("do") == "add" and act.get("kind") == "image":
            found = plan._work_file(act.get("file"), LARGEST)
            status, read = _call("put", {"board": on}, kwargs, found[1]) if found else (400, {"error": "imageInvalid"})
            if status is None or status >= 500 or status in (403, 404):
                return None, _told(status, read)
            act = {**act, **(read if status == 201 else {})}
            act.setdefault("title", found[0] if found else None)
        acts.append(act)
    return acts, None


def list_boards(args: dict, **kwargs) -> str:
    """The boards the person whose message is answered may see, or in a Run of nobody's the shared ones."""
    return _told(*_call("list", {}, kwargs))


def read_board(args: dict, **kwargs) -> str:
    """A board as a nested outline with its ids; or one thing of it, an image as a file of the work folder."""
    on = str(args.get("board") or "")
    status, read = _call("read", {"board": on, "node": args.get("id")}, kwargs)
    if status == 200 and read.get("image"):
        got, image = _call("image", {"board": on, "image": read.pop("image")}, kwargs)
        read["file"] = _kept(image) if got == 200 else None
        if not read["file"]:
            read["note"] = "Its image could not be put in your work folder just now, so you cannot look at it. Try again in a moment."
    return _told(status, read)


def _kept(image: dict) -> str | None:
    """An image of a board, put in the Agent's own folder of the work folder by the Library's own write, for the Engine itself
    holds that folder read-only. Its name is its content's, so one that is there already is the same."""
    data, profile = base64.b64decode(image["bytes"]), board._profile()
    name = f"whiteboard-{hashlib.sha256(data).hexdigest()[:16]}.{KINDS.get(image['type'], 'png')}"

    async def bytes_of():
        yield data

    async def put():
        command = await library._dial(profile, timeout=WAIT)
        try:
            await library.upload(profile, "", name, len(data), bytes_of(), command=command, work=library.WORK, timeout=WAIT)
        except library.Exists:
            pass

    try:
        generated._run(put)
    except Exception:  # noqa: BLE001 - a work folder that does not answer is said, and the rest of the reading stands
        return None
    return f"{plan.WORK}/{profile}/{name}"


def make_board(args: dict, **kwargs) -> str:
    """A board of the person's own, private until they share it; the Company's own in a Run of nobody's."""
    key = _key(args, kwargs, "make", args.get("title"), args.get("outline"))
    return _told(*_call("make", {"title": args.get("title"), "outline": args.get("outline"), "key": key}, kwargs), card=True)


def change_board(args: dict, **kwargs) -> str:
    """Many acts on one board, each done or refused by itself."""
    on, key = str(args.get("board") or ""), _key(args, kwargs, args.get("board"), args.get("acts"))
    acts, refused = _acts(args, kwargs, on)
    return refused or _told(*_call("change", {"board": on, "acts": acts, "key": key}, kwargs), card=True)


TEXT = {"type": "string"}
NUMBER = {"type": "number"}
# What is a node and what is its details (#5207), said by both tools that draw one.
RULE = ("A point gets its own node when it is a choice, a step or a part a person may move, discuss or turn into work by itself, or has such "
        "points under it. A reason, explanation, example, number or source goes in the details of its node; a node with only one node under it "
        "is a sign that the lower one is details. Details asked for go there too: what it is, why, how, how to tell it worked. Titles stay short.")
# The levels a node may have and what the details of each hold (#5239), said once: an Agent that has one of the tools has them all.
# The headings are lib/whiteboards/levels.mjs's, and a test holds the two together.
LEVELS = ("A node may have a level: its line begins with [Goal], [Strategy], [Decision] or [Work], any under any other. Goal, Strategy and "
          "Decision are read for good and hold everything worked out about them, each figure with its source and date: a first paragraph that says it in "
          "one or two sentences, then a heading for each part. Work is what one person or Agent can hand in, so somebody can say it is done; only Work becomes "
          "Tasks. The headings, in the board's language: Goal: Why (ليه), The numbers (الأرقام), What we will not do (مش هنعمل إيه). Strategy: Why, What we will do "
          "(هنعمل إيه), Evidence (الدليل), Alternatives (البدايل), Measure (المقياس). Decision: Why, Evidence, Alternatives, What would change our mind (إمتى نغيّر رأينا). "
          "Work: What is asked (المطلوب), Done when (يخلص لما).")
SCHEMAS = {
    "whiteboard_list": ("The whiteboards (mind maps) you may use: those of the person you are answering, and the shared ones.", {}, []),
    "whiteboard_read": ("Read a whiteboard: its mind map as a nested outline, then what is placed anywhere on it, each with its [id]; a node with a level is told by its summary. "
                        "With id, only that branch, frame or thing, each node's details whole as the lines that begin with > under it; an image comes as a file.",
                        {"board": TEXT, "id": TEXT}, ["board"]),
    "whiteboard_make": ("Draw a new whiteboard for the person: they see it beside the chat, private until they share it. title is the central "
                        "topic; outline is the branches as an indented list (- Branch, two spaces deeper for what is under it), "
                        "a few words a line. Lines that begin with > right under a branch are its details, in Markdown (headings, lists, - [ ] to-dos, "
                        "tables), and make no node. gtmworks arranges it. " + RULE + " " + LEVELS,
                        {"title": TEXT, "outline": TEXT, "key": TEXT}, ["title", "outline"]),
    "whiteboard_change": (
        "Change a whiteboard, many acts in one call, in order; each is done or refused by itself with why. id, to, from, in, before "
        "and after take an [id] you read, the ref an earlier act of this call gave, or root. Acts, by do:\n"
        "add: a node under to, with title, note (its details, in Markdown with line breaks), link, color, level, outline (branches under it), before or after a sibling, ref. Or, by kind, a thing placed "
        "anywhere: note, shape (rectangle, rounded, circle, diamond), text, frame, image (file in /work), with title, color, "
        "x, y, w, h, or in a frame; with no place it gets a free one. Or an arrow, from and to, with title.\n"
        "outline: an indented list as branches under to, > lines right under a branch its details.\n"
        "edit: title, note, link, color, level (goal, strategy, decision, work; none takes either off), w, h, shape of id. A note replaces the whole of the old one: read it first by id, and "
        "keep every line you do not change.\n"
        "move: a node under to, before or after a sibling; a placed thing to x, y or in a frame.\n"
        "fold: id, folded false opens it.\n"
        "delete: id, with its branch.\n"
        "rename: the board, title. tidy: arranges the map. archive: the board.\n"
        "Colors: red, orange, yellow, green, teal, blue, purple, pink. You cannot share a board, make it private or delete it for good: the person does, "
        "on the board's page. Levels, and what a node of each holds: as whiteboard_make says.\n" + RULE,
        {"board": TEXT, "acts": {"type": "array", "items": {"type": "object", "properties": {
            # No list of what an act may be: the Engine refuses a whole call over one word outside a list, and gtmworks one act.
            **{name: TEXT for name in ("do", "kind", "id", "to", "from", "in", "before", "after", "ref", "title", "note", "link", "color", "level", "shape", "outline", "file")},
            **{name: NUMBER for name in ("x", "y", "w", "h")}, "folded": {"type": "boolean"}}, "required": ["do"]}},
         "key": {"type": "string", "description": "The same key changes the board once."}}, ["board", "acts"]),
}
HANDLERS = {"whiteboard_list": list_boards, "whiteboard_read": read_board, "whiteboard_make": make_board, "whiteboard_change": change_board}
TOOLS = tuple(SCHEMAS)


def register(ctx) -> None:
    """The tools, and what they act by, on every Agent's profile."""
    ctx.register_hook("pre_llm_call", askers.began)
    ctx.register_hook("on_session_end", askers.ended)
    for name, (description, properties, required) in SCHEMAS.items():
        schema = {"name": name, "description": description, "parameters": {"type": "object", "properties": properties, "required": required}}
        ctx.register_tool(name=name, toolset="gtmworks", schema=schema, handler=HANDLERS[name], description=description)
