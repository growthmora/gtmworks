"""A Company Agent added to a Plan board as a member (#3421, spec #3414, ADR 0068): a board Member's acts as its tools, on
every Agent's profile, in any Run.

Each tool calls gtmworks's route for member Agents (app/api/plan-board/member, lib/plan-board-member-agent.mjs) with the
Company's one key (the Engine's own ``API_SERVER_KEY``, kept in the Engine's environment, never in a prompt) and the name
of the profile it runs in; gtmworks maps the profile to its Agent, and the Add-on answers as that Agent from its member
rows alone, by the board's own rules: an Observer is refused every change, and a board the Agent is not a member of,
Company-visible or public, is refused like a missing one. The tools are the Add-on's own routes, not a second copy of its
rules. Names and shapes follow Trello's MCP server where they map, so instructions written for it carry over.

- ``plan_list_boards``: the boards the Agent is a member of, with its Board role on each and whether it manages it (#5563,
  board_manage.py);
- ``plan_get_board``: a board's lists, cards, labels, Custom Fields and people;
- ``plan_get_card``: a card, its description, dates, labels, people, checklists and comments;
- ``plan_add_card_to_list``: a card made in a list, once for its key;
- ``plan_update_card_details``: a card's name, description (naming the text it read), dates, labels, members, Custom
  Fields and cover;
  either takes its description as text, or from a file of the Company's work folder (``descriptionFile``, #3492), so
  text the Agent already holds in a file lands on the card exactly as it is, never retyped;
- ``plan_move_card``, ``plan_archive_card``, ``plan_restore_card``;
- ``plan_add_checklist_item``, ``plan_update_checklist_item``, ``plan_delete_checklist_item``;
- ``plan_attach_file_to_card``: a file of the Company's work folder attached, once for its key;
- ``plan_add_comment``: a comment under the Agent's own name;
- ``plan_submit_content``: a card's finished content submitted to the board's reviewer (#5555), whose answer
  ``plan_get_card`` reads back;
- ``plan_write_channel``: one channel of a card's Content section added, changed or removed (#5840);
- ``plan_hold_content``, ``plan_join_channel``: a submission put on hold with a reason or taken off it, and a card said to
  be another channel of a card's piece, or no more (#5556).
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import pathlib
import re
import urllib.error
import urllib.parse
import urllib.request

from . import plan

ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
KEY = re.compile(r"^[A-Za-z0-9_.:-]{8,128}$")
SESSION = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
UNREACHABLE = plan.UNREACHABLE
NOT_A_MEMBER = ("You are not a member of that Plan board, or it is not there. An Admin of the board adds you as a Member "
                "or an Observer; until then, ask in a comment where you were mentioned, or answer here.")
# What a refusal the Add-on gives means, said so the Agent can say it.
# The platforms a channel of a card's content may name (#5837), as addons/plan-board/public/platforms.mjs lists them.
PLATFORMS = ("facebook", "instagram", "tiktok", "youtube", "linkedin", "x", "threads", "whatsapp", "telegram", "snapchat",
             "email", "website", "other")
REASONS = {
    "notAMember": NOT_A_MEMBER,
    "notAnAgent": "gtmworks does not know this profile as an Agent of a Company whose Plan board is on.",
    "notFound": NOT_A_MEMBER,
    "viewerOnly": "You are an Observer on this board: you read it, and change nothing on it.",
    "descriptionChanged": ("The description changed since you read it. Read the card again, fold your change into the "
                           "newer text, and save that, naming the text you read."),
    "keyUsed": "That key was used for another act. Use a new key.",
    "boardInvalid": "That board is not one of yours, or it is closed.",
    "listInvalid": "That list is not on the board.",
    # A card's content submitted for review (#5555, addons/plan-board/store/content.mjs).
    "contentNoReviewer": "This board has no content reviewer yet. An Admin of the board names one; until then nothing can be submitted.",
    "contentRejected": "The reviewer rejected this idea. It can be submitted again only once they allow it on the card.",
    "contentMirror": "This card is a mirror. Submit the card it shows.",
    "contentNoChannels": "Give at least one channel with its text.",
    "contentTooManyChannels": "A submission holds at most 10 channels.",
    "contentChannelName": "Each channel has a name of 1 to 60 characters.",
    "contentChannelTwice": "Two channels have one name. Give each channel once.",
    "contentPlatformUnknown": f"This platform is not one gtmworks knows. Give one of {', '.join(PLATFORMS)}, or none.",
    "contentNoText": "This channel has no text.",
    "contentTextTooLong": "This channel's text is longer than 16384 characters.",
    "contentTooManyAttachments": "A channel holds at most 20 pictures and videos.",
    "contentAttachmentMissing": "This attachment is not on the card. Read the card for its attachments' ids.",
    "contentAttachmentLink": "This attachment is a link. Attach the picture or the video itself.",
    "contentAttachmentKind": "This attachment is neither a picture (PNG, JPEG, GIF or WebP) nor an MP4 video.",
    "contentAttachmentTwice": "One attachment is named twice in this channel.",
    "contentUnsent": ("The card's Content section holds words of this channel that no submission has, and this one does not. Read the "
                      "card, and submit without channels to send the section as it is, or change the channel first (plan_write_channel)."),
    "contentChannelChanged": "This channel was changed since you read it. Read the card again, then write it again.",
    "contentChannelGone": "This channel is no longer in the card's Content section. Read the card again.",
    "contentOnHold": "This card is on hold. Take it off hold first (plan_hold_content).",
    "contentNotWaiting": "Nothing of this card waits for the reviewer now, so there is nothing to put on hold.",
    "contentHoldReason": "Say why it is on hold, in 1 to 1000 characters.",
    "pieceCardInvalid": "That is not another open card of the same board.",
    "mirrorCard": "A mirror is no channel of a piece. Name the card it shows.",
    "contentNotChecked": "Say who checked the piece (checkedBy), in 1 to 200 characters.",
}


# The longest description the Add-on keeps, in characters (addons/plan-board/store/cards.mjs, `descriptionTooLong`).
LONGEST_DESCRIPTION = 16384


def _description(args: dict) -> tuple[str | None, str | None]:
    """The description the Agent gave, as ``(text, error)``: its ``description`` as it typed it, or the text of a file of
    the Company's work folder it named as ``descriptionFile`` (#3492), read as plan_attach_file_to_card reads its file
    (``plan._work_file``) and taken whole, as UTF-8, so the card holds exactly the file's text, its line ends as ``\n``
    as the Add-on keeps every description (store/cards.mjs ``descriptionOf``). Never both."""
    named = args.get("descriptionFile")
    typed = args.get("description")
    if named in (None, ""):
        return (None if typed is None else str(typed)), None
    if typed is not None:
        return None, "Give the description as text or as descriptionFile, not both."
    found = plan._work_file(named)
    if not found:
        return None, f"{named} is not a file of the work folder of at most 10 MB."
    try:
        text = found[1].decode("utf-8")
    except UnicodeDecodeError:
        return None, f"{named} is not UTF-8 text."
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > LONGEST_DESCRIPTION:
        return None, f"{named} is longer than a description's {LONGEST_DESCRIPTION} characters."
    return text, None


def _profile() -> str:
    """The profile the tool runs in: the Engine's home, set per profile as the plugin loads."""
    from hermes_constants import get_hermes_home
    return pathlib.Path(str(get_hermes_home())).name


def _answer(success: bool, **fields) -> str:
    return json.dumps({"success": success, **fields}, ensure_ascii=False)


def _ask(method: str, path: str, session: str, body=None, headers: dict | None = None):
    """One call of gtmworks's route for member Agents: its status and its JSON."""
    # UTF-8 as it is, not escaped (#3492): a description in Arabic or with emoji is sent at its own size.
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body, ensure_ascii=False).encode()
    sent = {"Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}", "X-Gtmworks-Profile": _profile(),
            **({"X-Gtmworks-Session": session} if SESSION.match(session or "") else {}),
            **({"Content-Type": "application/json"} if data is not None and not isinstance(body, bytes) else {}),
            **(headers or {})}
    request = urllib.request.Request(f"{plan.ADDRESS}/api/plan-board/member/{path}", data=data, method=method, headers=sent)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"null")
        except ValueError:
            return error.code, None
    except (urllib.error.URLError, OSError, ValueError):
        return None, None


def _refusal(status, read) -> str:
    if status is None or status >= 500:
        return _answer(False, error=UNREACHABLE)
    reason = read.get("error") if isinstance(read, dict) else None
    said = REASONS.get(reason) or (NOT_A_MEMBER if status == 404 else f"gtmworks refused this ({reason or status}).")
    extra = {"description": read["description"]} if reason == "descriptionChanged" and isinstance(read, dict) else {}
    if str(reason or "").startswith("content"):
        extra = {name: read[name] for name in ("channel", "attachment") if read.get(name)}
    return _answer(False, error=said, reason=reason or status, **extra)


def _id(value) -> str | None:
    found = str(value or "").strip().lower()
    return found if ID.match(found) else None


def _session(kwargs) -> str:
    return str(kwargs.get("session_id") or "")


def _key(args: dict, session: str, *parts) -> str | None:
    """The idempotency key of a make-card or an attach: the one the Agent gave, or one made from its session and what it
    asked, so the same call retried in its Run answers the first result."""
    given = args.get("key")
    if given not in (None, ""):
        return str(given) if KEY.match(str(given)) else None
    return "auto:" + hashlib.sha256(json.dumps([session, *parts], ensure_ascii=False).encode()).hexdigest()[:48]


def list_boards(args: dict, **kwargs) -> str:
    status, read = _ask("GET", "boards", _session(kwargs))
    return _answer(True, boards=read) if status == 200 else _refusal(status, read)


def get_board(args: dict, **kwargs) -> str:
    board = _id(args.get("boardId"))
    if not board:
        return _answer(False, error="Name the board by its id (plan_list_boards gives them).")
    status, read = _ask("GET", f"boards/{board}", _session(kwargs))
    return _answer(True, board=read) if status == 200 else _refusal(status, read)


def get_card(args: dict, **kwargs) -> str:
    card = _id(args.get("cardId"))
    if not card:
        return _answer(False, error="Name the card by its id.")
    status, read = _ask("GET", f"cards/{card}", _session(kwargs))
    return _answer(True, **read) if status == 200 and isinstance(read, dict) else _refusal(status, read)


def add_card_to_list(args: dict, **kwargs) -> str:
    session = _session(kwargs)
    listed = _id(args.get("listId"))
    name = str(args.get("name") or "").strip()
    if not listed or not name:
        return _answer(False, error="Give the list's id and the card's name.")
    description, error = _description(args)
    if error:
        return _answer(False, error=error)
    # A description from a file is named in the key by its path, not its text (#3492): the same call retried after the
    # file was changed answers the card it made, never makes a second.
    named = args.get("descriptionFile")
    key = _key(args, session, "card", listed, name, {"file": str(named)} if named not in (None, "") else description)
    if not key:
        return _answer(False, error="A key is 8 to 128 letters, digits, dots, colons, dashes or underscores.")
    body = {"name": name, "key": key, **({"description": str(description)} if description else {})}
    status, read = _ask("POST", f"lists/{listed}/cards", session, body)
    if status in (200, 201) and isinstance(read, dict):
        return _answer(True, card=read.get("id"), repeated=bool(read.get("repeated")), key=key)
    return _refusal(status, read)


def update_card_details(args: dict, **kwargs) -> str:
    """Each change asked, one at a time over the Add-on's own routes; what was done and what was refused."""
    session = _session(kwargs)
    card = _id(args.get("cardId"))
    if not card:
        return _answer(False, error="Name the card by its id.")
    calls = []
    if args.get("name") not in (None, ""):
        calls.append(("name", "PATCH", f"cards/{card}", {"name": str(args["name"])}))
    description, error = _description(args)
    if error:
        return _answer(False, error=error)
    if description is not None:
        if args.get("opened") is None:
            return _answer(False, error=("Name the description you read (`opened`, as plan_get_card gave it), so a newer "
                                         "one is never saved over."))
        calls.append(("description", "PATCH", f"cards/{card}", {"description": description, "opened": str(args["opened"])}))
    marking = isinstance(args.get("dueComplete"), bool)
    if "start" in args or "due" in args or marking:
        # The card's dates as they are: the Add-on sets the four at once, and marks a due date done only for the one the
        # card has (the change of an occurrence a completion moved on from is ignored).
        status, read = _ask("GET", f"cards/{card}", session)
        now = read.get("card") if status == 200 and isinstance(read, dict) else None
        if not isinstance(now, dict):
            return _refusal(status, read)
        due = args["due"] if "due" in args else now.get("due")
        if "start" in args or "due" in args:
            # What the Agent did not name is kept as the card has it; a due date taken off takes its repeat and reminder.
            calls.append(("dates", "PATCH", f"cards/{card}", {"dates": {"start": args["start"] if "start" in args else now.get("start"),
                                                                       "due": due, "repeat": now.get("repeat") if due else None,
                                                                       "reminder": now.get("reminder") if due else None}}))
        if marking:
            calls.append(("dueComplete", "PATCH", f"cards/{card}", {"complete": args["dueComplete"], **({"due": due} if due else {})}))
    for label in args.get("addLabels") or []:
        calls.append((f"label {label}", "POST", f"cards/{card}/labels", {"label": str(label)}))
    for label in args.get("removeLabels") or []:
        if _id(label):
            calls.append((f"label {label}", "DELETE", f"cards/{card}/labels/{_id(label)}", None))
    for member in args.get("addMembers") or []:
        calls.append((f"member {member}", "POST", f"cards/{card}/members", {"person": str(member)}))
    for member in args.get("removeMembers") or []:
        if _id(member):
            calls.append((f"member {member}", "DELETE", f"cards/{card}/members/{_id(member)}", None))
    fields = args.get("customFields") or {}
    if isinstance(fields, dict):
        for field, value in fields.items():
            if _id(field):
                calls.append((f"field {field}", "PUT", f"cards/{card}/fields/{_id(field)}", {"value": value}))
    if "cover" in args:
        cover = args.get("cover")
        calls.append(("cover", "DELETE", f"cards/{card}/cover", None) if cover in (None, "") else
                     ("cover", "PUT", f"cards/{card}/cover", {"attachment": str(cover)} if _id(cover) else {"colour": str(cover)}))
    if not calls:
        return _answer(False, error="Say what to change.")
    done, refused = [], []
    for what, method, path, body in calls:
        status, read = _ask(method, path, session, body)
        if status is not None and status < 300:
            done.append(what)
        else:
            refused.append({"change": what, **json.loads(_refusal(status, read))})
    return _answer(not refused, changed=done, **({"refused": refused} if refused else {}))


def move_card(args: dict, **kwargs) -> str:
    card, listed = _id(args.get("cardId")), _id(args.get("listId"))
    if not card or not listed:
        return _answer(False, error="Give the card's id and the list's id.")
    body = {"list": listed, "at": "top" if args.get("position") == "top" else "end"}
    board = _id(args.get("boardId"))
    if board:
        body["board"] = board
    status, read = _ask("POST", f"cards/{card}/move", _session(kwargs), body)
    return _answer(True, card=card, list=listed) if status == 200 else _refusal(status, read)


def archive_card(args: dict, **kwargs) -> str:
    return _archived(args, kwargs, True)


def restore_card(args: dict, **kwargs) -> str:
    return _archived(args, kwargs, False)


def _archived(args: dict, kwargs: dict, archived: bool) -> str:
    card = _id(args.get("cardId"))
    if not card:
        return _answer(False, error="Name the card by its id.")
    status, read = _ask("PATCH", f"cards/{card}", _session(kwargs), {"archived": archived})
    return _answer(True, card=card, archived=archived) if status == 200 else _refusal(status, read)


def add_checklist_item(args: dict, **kwargs) -> str:
    session = _session(kwargs)
    text = str(args.get("text") or "").strip()
    if not text:
        return _answer(False, error="Give the item's text.")
    checklist = _id(args.get("checklistId"))
    if not checklist:
        card = _id(args.get("cardId"))
        if not card:
            return _answer(False, error="Give the checklist's id, or the card's id and a checklist name to make.")
        status, made = _ask("POST", f"cards/{card}/checklists", session, {"name": str(args.get("checklistName") or "Checklist")})
        if status != 201 or not isinstance(made, dict):
            return _refusal(status, made)
        checklist = _id(_made(made))
        if not checklist:
            return _answer(False, error=UNREACHABLE)
    status, read = _ask("POST", f"checklists/{checklist}/items", session, {"name": text})
    return _answer(True, checklist=checklist, item=_made(read)) if status == 201 else _refusal(status, read)


def _made(read):
    """The id of what a checklist's route made: the card it answers names it (`made`)."""
    made = read.get("made") if isinstance(read, dict) else None
    return made.get("id") if isinstance(made, dict) else None


def update_checklist_item(args: dict, **kwargs) -> str:
    item = _id(args.get("checkItemId"))
    if not item:
        return _answer(False, error="Name the item by its id.")
    if isinstance(args.get("checked"), bool):
        body = {"checked": args["checked"]}
    elif args.get("text"):
        body = {"name": str(args["text"])}
    else:
        return _answer(False, error="Say `checked` (true or false) or the item's new `text`.")
    status, read = _ask("PATCH", f"items/{item}", _session(kwargs), body)
    return _answer(True, item=item) if status == 200 else _refusal(status, read)


def delete_checklist_item(args: dict, **kwargs) -> str:
    item = _id(args.get("checkItemId"))
    if not item:
        return _answer(False, error="Name the item by its id.")
    status, read = _ask("DELETE", f"items/{item}", _session(kwargs))
    return _answer(True, item=item) if status == 200 else _refusal(status, read)


def attach_file_to_card(args: dict, **kwargs) -> str:
    session = _session(kwargs)
    card = _id(args.get("cardId"))
    if not card:
        return _answer(False, error="Name the card by its id.")
    found = plan._work_file(args.get("path"))
    if not found:
        return _answer(False, error=f"{args.get('path')} is not a file of the work folder of at most 10 MB.")
    name, data = found
    key = _key(args, session, "attachment", card, name, hashlib.sha256(data).hexdigest())
    if not key:
        return _answer(False, error="A key is 8 to 128 letters, digits, dots, colons, dashes or underscores.")
    kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
    status, read = _ask("POST", f"cards/{card}/attachments", session, data,
                        {"Content-Type": kind, "X-Plan-Board-Upload": urllib.parse.quote(name), "X-Plan-Board-Key": key})
    if status in (200, 201) and isinstance(read, dict):
        return _answer(True, attachment=read.get("attachment"), repeated=bool(read.get("repeated")), key=key)
    return _refusal(status, read)


def add_comment(args: dict, **kwargs) -> str:
    card = _id(args.get("cardId"))
    text = str(args.get("text") or "").strip()
    if not card or not text:
        return _answer(False, error="Give the card's id and the comment's text.")
    status, read = _ask("POST", f"cards/{card}/comments", _session(kwargs), {"body": text})
    return _answer(True, comment=read.get("id")) if status == 201 and isinstance(read, dict) else _refusal(status, read)


def submit_content(args: dict, **kwargs) -> str:
    """A card's finished content submitted for its board's reviewer (#5555): the same content sent again while it waits is
    the submission already there, so a retry makes no second."""
    card = _id(args.get("cardId"))
    channels = args.get("channels")
    if not card or (channels is not None and (not isinstance(channels, list) or not all(isinstance(one, dict) for one in channels))):
        return _answer(False, error="Give the card's id and its channels, each with its name and text.")
    body = {"checkedBy": args.get("checkedBy")}
    if channels is not None:
        body["channels"] = [{"name": one.get("name"), "text": one.get("text"), "attachments": one.get("attachments") or [],
                             **({"platform": one["platform"]} if one.get("platform") not in (None, "") else {})}
                            for one in channels]
    status, read = _ask("POST", f"cards/{card}/content", _session(kwargs), body)
    if status not in (200, 201) or not isinstance(read, dict):
        return _refusal(status, read)
    newest = (read.get("submissions") or [{}])[0]
    return _answer(True, submission=newest.get("id"), version=newest.get("version"), state=newest.get("state"),
                   reviewer=(read.get("reviewer") or {}).get("name"), repeated=bool(read.get("repeated")))


def write_channel(args: dict, **kwargs) -> str:
    """One channel of a card's Content section added, changed or removed (#5840): a change names the channel as
    it was read, whole, so nobody's newer words or files are written over."""
    card, channel, opened = _id(args.get("cardId")), args.get("channelId"), args.get("opened")
    if not card or (channel is not None and not _id(channel)):
        return _answer(False, error="Give the card's id, and the channel's when you change one.")
    fields = {one: args[one] for one in ("name", "platform", "text", "attachments") if one in args}
    if channel is None:
        status, read = _ask("POST", f"cards/{card}/content/channels", _session(kwargs), fields)
    elif not isinstance(opened, dict):
        return _answer(False, error="Give the channel as you read it (opened).")
    else:
        status, read = _ask("PATCH", f"cards/{card}/content/channels/{_id(channel)}", _session(kwargs),
                            {**fields, "opened": opened, "remove": args.get("remove") is True})
    if status not in (200, 201) or not isinstance(read, dict):
        return _refusal(status, read)
    return _answer(True, channels=[{"id": one.get("id"), "name": one.get("name")} for one in read.get("channels") or []])


def hold_content(args: dict, **kwargs) -> str:
    """A card's submission that waits put on hold with why, or taken off hold (#5556): never an answer."""
    card, reason = _id(args.get("cardId")), args.get("reason")
    if not card or "reason" not in args:
        return _answer(False, error="Give the card's id and why it is on hold, or null to take it off hold.")
    status, read = _ask("DELETE" if reason is None else "PUT", f"cards/{card}/content/hold", _session(kwargs),
                        None if reason is None else {"reason": str(reason)})
    if status != 200 or not isinstance(read, dict):
        return _refusal(status, read)
    return _answer(True, state=((read.get("submissions") or [{}])[0]).get("state"))


def join_channel(args: dict, **kwargs) -> str:
    """A card said to be another channel of a card of its board, or no channel of another any more (#5556)."""
    card, other = _id(args.get("cardId")), args.get("ofCardId")
    if not card or "ofCardId" not in args or (other is not None and not _id(other)):
        return _answer(False, error="Give the card's id and the card it is another channel of, or null to undo it.")
    status, read = _ask("DELETE" if other is None else "PUT", f"cards/{card}/piece", _session(kwargs),
                        None if other is None else {"of": _id(other)})
    return _answer(True, joined=other is not None) if status == 200 else _refusal(status, read)


ID_FIELD = {"type": "string", "description": "An id, as plan_list_boards, plan_get_board or plan_get_card give it."}
KEY_FIELD = {"type": "string", "description": ("Optional. The same key on a retry answers the first result instead of "
                                               "doing it twice; one is made for you from the call when you give none, so give each its own key "
                                               "to make two of the same in one Run.")}
DESCRIPTION_FILE_FIELD = {"type": "string", "description": (
    "Instead of description: a UTF-8 text file of the Company's work folder (under /work), whose whole text becomes the "
    "description exactly as the file holds it (line ends kept as \\n). Use it for text you already wrote or approved in a file: write it once, "
    "check it there, and never retype it.")}
SCHEMAS = {
    "plan_list_boards": ("List the Plan boards you are a member of, with your Board role on each (member or observer) and whether you "
                         "manage it (manages): its lists, your own rules and buttons, and how it shows.", {}, []),
    "plan_get_board": ("Read a Plan board you are a member of: its lists and cards, labels, Custom Fields and people.",
                       {"boardId": ID_FIELD}, ["boardId"]),
    "plan_get_card": ("Read a Plan card on a board you are a member of: its list, description, dates, labels, people, "
                      "checklists and comments, and its content (content): the channels of its Content section now (channels), each with "
                      "its id, platform, text and attachments, whether they changed since they were last submitted (edited), and each "
                      "submission with the reviewer's answers with their reasons, their note and their numbered comments. A comment is about its "
                      "channel's words in quote, letter for letter, or about an attachment: a point of a picture (x and y, "
                      "shares of its width and height from its left and top, so 0.5 is the middle) or a second of a video.",
                      {"cardId": ID_FIELD}, ["cardId"]),
    "plan_add_card_to_list": ("Make a card in a list of a board you are a Member of, with its description if you give one: "
                              "as text, or from a file of the work folder (descriptionFile), which keeps the file's text exactly (line ends as \\n).",
                              {"listId": ID_FIELD, "name": {"type": "string"},
                               "description": {"type": "string", "description": "In Markdown."},
                               "descriptionFile": DESCRIPTION_FILE_FIELD, "key": KEY_FIELD},
                              ["listId", "name"]),
    "plan_update_card_details": ("Change a card: its name, description, dates, labels, members, Custom Fields or cover. "
                                 "A description change, as text or from a file of the work folder (descriptionFile), names "
                                 "the description you read (`opened`), and is refused if it changed since; read the card again then.",
                                 {"cardId": ID_FIELD, "name": {"type": "string"},
                                  "description": {"type": "string", "description": "The whole new description, in Markdown."},
                                  "descriptionFile": DESCRIPTION_FILE_FIELD,
                                  "opened": {"type": "string", "description": "The description as you read it."},
                                  "start": {"type": ["string", "null"], "description": "ISO date and time, or null."},
                                  "due": {"type": ["string", "null"], "description": "ISO date and time, or null."},
                                  "dueComplete": {"type": "boolean"},
                                  "addLabels": {"type": "array", "items": {"type": "string"}},
                                  "removeLabels": {"type": "array", "items": {"type": "string"}},
                                  "addMembers": {"type": "array", "items": {"type": "string"}, "description": "People's or Agents' ids."},
                                  "removeMembers": {"type": "array", "items": {"type": "string"}},
                                  "customFields": {"type": "object", "description": "Field id to its value."},
                                  "cover": {"type": ["string", "null"], "description": "An attachment's id or a colour; null takes it off."}},
                                 ["cardId"]),
    "plan_move_card": ("Move a card to a list's bottom (or top), on its board or another board you are a Member of.",
                       {"cardId": ID_FIELD, "listId": ID_FIELD, "boardId": ID_FIELD,
                        "position": {"type": "string", "enum": ["top", "bottom"]}}, ["cardId", "listId"]),
    "plan_archive_card": ("Archive a card.", {"cardId": ID_FIELD}, ["cardId"]),
    "plan_restore_card": ("Restore an archived card to its list.", {"cardId": ID_FIELD}, ["cardId"]),
    "plan_add_checklist_item": ("Add an item to a card's checklist, or to a new checklist on the card.",
                                {"checklistId": ID_FIELD, "cardId": ID_FIELD, "checklistName": {"type": "string"},
                                 "text": {"type": "string"}}, ["text"]),
    "plan_update_checklist_item": ("Tick or untick a checklist item, or change its text.",
                                   {"checkItemId": ID_FIELD, "checked": {"type": "boolean"}, "text": {"type": "string"}},
                                   ["checkItemId"]),
    "plan_delete_checklist_item": ("Remove a checklist item.", {"checkItemId": ID_FIELD}, ["checkItemId"]),
    "plan_attach_file_to_card": ("Attach a file of the Company's work folder (under /work, at most 10 MB) to a card.",
                                 {"cardId": ID_FIELD, "path": {"type": "string"}, "key": KEY_FIELD}, ["cardId", "path"]),
    "plan_add_comment": ("Comment on a card under your own name. Markdown is kept.",
                         {"cardId": ID_FIELD, "text": {"type": "string"}}, ["cardId", "text"]),
    "plan_submit_content": ("Submit a card's finished content to the board's content reviewer, who accepts it, asks for "
                            "changes or rejects the idea, with reasons, a note or comments on its parts, or without any. Submit only what was checked and is ready to be published as it "
                            "is. Leave channels out to submit the card's Content section as it stands. Read the answer later with plan_get_card. If the card's description or a submitted "
                            "attachment changes afterwards, submit it again.",
                            {"cardId": ID_FIELD,
                             "channels": {"type": "array", "description": "One entry for each channel the piece is for. The card's Content section then says the same.",
                                          "items": {"type": "object", "required": ["name", "text"], "properties": {
                                              "name": {"type": "string", "description": "The channel, such as Instagram."},
                                              "platform": {"type": "string", "enum": list(PLATFORMS), "description": (
                                                  "The platform the channel is on, whose logo is shown beside its name. Leave it out when none fits.")},
                                              "text": {"type": "string", "description": "The exact text its audience will read."},
                                              "attachments": {"type": "array", "items": {"type": "string"}, "description": (
                                                  "Ids of the card's own pictures and MP4 videos, in the order they are shown.")}}}},
                             "checkedBy": {"type": "string", "description": "Who checked the piece before you submit it."}},
                            ["cardId", "checkedBy"]),
    "plan_write_channel": ("Write one channel of a card's Content section, where the team prepares what is published on each channel "
                           "before it is submitted for review: add a channel (no channelId), or change or remove one. The card's "
                           "description stays for the brief. A change after a submission means it is submitted again.",
                           {"cardId": ID_FIELD, "channelId": {**ID_FIELD, "description": "The channel's id, as plan_get_card gives it in content.channels. Leave it out to add one."},
                            "name": {"type": "string", "description": "The channel, such as Instagram."},
                            "platform": {"type": ["string", "null"], "description": f"The platform the channel is on ({', '.join(PLATFORMS)}), or null for none."},
                            "text": {"type": "string", "description": "The exact text its audience will read."},
                            "attachments": {"type": "array", "items": {"type": "string"}, "description": (
                                "Ids of the card's own pictures and MP4 videos, in the order they are shown.")},
                            "opened": {"type": "object", "description": "With channelId: the channel as plan_get_card gave it, whole. It is refused if anything of it changed since."},
                            "remove": {"type": "boolean", "description": "true removes the channel. Its files stay on the card."}},
                           ["cardId"]),
    "plan_hold_content": ("Put a card's submission that waits for the reviewer on hold, with the reason the team paused it: it leaves "
                          "the reviewer's feed and is no answer. Or take it off hold: it waits again, unless the card changed "
                          "meanwhile, and then it is submitted again.",
                          {"cardId": ID_FIELD, "reason": {"type": ["string", "null"], "description": "Why it is on hold, or null to take it off hold."}},
                          ["cardId", "reason"]),
    "plan_join_channel": ("Say a card is another channel of the same piece as another card of its board, so the board's Calendar shows "
                          "the two as one entry when they are due at the same time; or undo it. Each card stays its own.",
                          {"cardId": ID_FIELD, "ofCardId": {"type": ["string", "null"], "description": "A card of the piece, or null when the card is no channel of another any more."}},
                          ["cardId", "ofCardId"]),
}
HANDLERS = {
    "plan_list_boards": list_boards, "plan_get_board": get_board, "plan_get_card": get_card,
    "plan_add_card_to_list": add_card_to_list, "plan_update_card_details": update_card_details,
    "plan_move_card": move_card, "plan_archive_card": archive_card, "plan_restore_card": restore_card,
    "plan_add_checklist_item": add_checklist_item, "plan_update_checklist_item": update_checklist_item,
    "plan_delete_checklist_item": delete_checklist_item, "plan_attach_file_to_card": attach_file_to_card,
    "plan_add_comment": add_comment, "plan_submit_content": submit_content,
    "plan_write_channel": write_channel,
    "plan_hold_content": hold_content, "plan_join_channel": join_channel,
}
TOOLS = tuple(SCHEMAS)


def register(ctx) -> None:
    """The member tools, on every Agent's profile: any Agent may be added to a Plan board."""
    for name, (description, properties, required) in SCHEMAS.items():
        schema = {"name": name, "description": description,
                  "parameters": {"type": "object", "properties": properties, "required": required}}
        ctx.register_tool(name=name, toolset="gtmworks", schema=schema, handler=HANDLERS[name], description=description)
