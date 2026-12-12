"""An Agent mentioned on a Plan card (#1384, spec #1365, ADR 0045 item 4), or the Company's main Agent doing an AI act a
person asked on one (#1385: summarise it, suggest a checklist, make a cover image, make a card from an image): the tools
of its Run, on every Agent's profile, and the grants they carry.

A Member mentions an Agent in a Plan card's comment; gtmworks's worker starts the Agent's Run in a session it names for
the mention, and first hands the plugin, through its route (dashboard/plugin_api.py), the grant of that session: good
for the mention's board and card, acting for the Member who mentioned it, while the Run lasts (lib/plan-board-mentions.mjs).
The grant is kept in the plugin's own data of the Agent's profile (plugins/plugin_storage.py), never in the plugin's
folder, and taken back once the Run ended.

- ``gtmworks_plan_card``: the card, as the Member reads it: its board's and list's names, its description, dates,
  labels, people and checklists, its comments, and which comment mentioned the Agent;
- ``gtmworks_plan_board``: the rest of its board, as the Member reads it;
- ``gtmworks_plan_comment``: a comment on the card, under the Agent's name, with files from the Company's work folder;
- ``gtmworks_plan_suggest``: in an AI act's Run (#1385), what the Agent suggests for it (a summary, a checklist, a card,
  a board to make (#2451), or the image it made for a cover), offered to the person who asked, who adds it or not. In an act's Run the card tool
  reads what the act is about, and for a card made from an image it saves that image where the Agent's vision tool
  reads it.

Each calls gtmworks's route for the tools (app/api/plan-board/agent, lib/plan-board-agent.mjs) with the grant, and
nothing else: gtmworks checks the grant again on every call, and refuses it once the Run ended, for any other board or
card, and for whatever is not one of the three. No tool moves, changes, archives or joins a card. In a session that holds
no grant, every tool refuses with a reason the Agent can say. Everything else the Agent does in its Run is its own, with
its full power (ADR 0020)."""
from __future__ import annotations

import json
import mimetypes
import os
import pathlib
import re
import stat
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

NAME = "gtmworks"
CARD_TOOL = "gtmworks_plan_card"
BOARD_TOOL = "gtmworks_plan_board"
COMMENT_TOOL = "gtmworks_plan_comment"
SUGGEST_TOOL = "gtmworks_plan_suggest"
TOOLS = (CARD_TOOL, BOARD_TOOL, COMMENT_TOOL, SUGGEST_TOOL)
# Where the Engine reaches gtmworks: the app joins every Engine's network as `web` (scripts/engine-template.yml).
ADDRESS = os.environ.get("GTMWORKS_APP_ADDRESS", "http://web:3000").rstrip("/")
# A grant as gtmworks writes it (lib/plan-board-mentions.mjs): 32 random bytes, base64url.
GRANT = re.compile(r"^[A-Za-z0-9_-]{43}$")
ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
# The Company's work folder as the Agent's terminal and files name it, and where the Engine reads it (read-only,
# scripts/engine-template.yml).
WORK = "/work"
WORK_HERE = os.environ.get("GTMWORKS_WORK_FOLDER", "/opt/data/work")
# The largest file a comment takes, as a Plan card's attachment (addons/plan-board/files.mjs largestFile).
LARGEST_FILE = 10 * 1024 * 1024
MOST_FILES = 10
# How long a grant no tool has used is kept when gtmworks never takes it back (a worker stopped for good): a day. Each
# use keeps it a day more, so a Run that goes on using its tools keeps them until gtmworks takes the grant back.
LONGEST_SECONDS = 24 * 3600

NO_GRANT = ("These Plan card tools work only in the Run a Member started by mentioning you on a Plan card, or by asking "
            "you for an AI act on one, while it lasts. Answer here instead.")
# The images a suggested cover may be, by their first bytes (the Plan board's image types, addons/plan-board/files.mjs).
IMAGE_STARTS = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF87a", "image/gif"), (b"GIF89a", "image/gif"))
# Where an image the Agent may hand is read from, besides the work folder, when no profile home is known (tests).
ENGINE_DATA = os.environ.get("HERMES_HOME", "/opt/data")
ENDED = "This Run has ended, so the Plan card can no longer be read or commented on."
UNREACHABLE = "gtmworks did not answer just now. Try again in a moment."

CARD_SCHEMA = {
    "name": CARD_TOOL,
    "description": ("Read the Plan card you were mentioned on, or asked an AI act on, as the Member who asked reads it: its "
                    "board and list, its description, dates, labels, people and checklists, its comments newest first, and "
                    "`mentionedIn`, the comment that mentioned you, or `act`, the act asked. For a card to make from an "
                    "image it reads the list and saves the image, giving `image.path` for your vision tool. Works only in "
                    "the Run that mention or act started."),
    "parameters": {"type": "object", "properties": {}, "required": []},
}
BOARD_SCHEMA = {
    "name": BOARD_TOOL,
    "description": ("Read the whole Plan board the card you were mentioned on is on, as the Member who mentioned you reads "
                    "it: its lists and their cards. Works only in the Run that mention started, and for that board alone."),
    "parameters": {"type": "object", "properties": {}, "required": []},
}
COMMENT_SCHEMA = {
    "name": COMMENT_TOOL,
    "description": ("Answer the Member who mentioned you with a comment on the Plan card, under your name. Markdown is "
                    "kept. Attach files you made in the Company's work folder by their paths. This is the only way to "
                    "write on the card: no tool moves, changes, archives or joins it. Works only in the Run that "
                    "mention started."),
    "parameters": {
        "type": "object",
        "properties": {
            "text": {"type": "string", "description": "The comment, in Markdown, in the language the Member wrote in."},
            "files": {"type": "array", "items": {"type": "string"},
                      "description": "Paths of files in the Company's work folder (under /work) to attach, at most 10, each up to 10 MB."},
        },
        "required": ["text"],
    },
}


SUGGEST_SCHEMA = {
    "name": SUGGEST_TOOL,
    "description": ("Hand your result for the AI act a Member asked of you on a Plan card: it is offered to them as a "
                    "suggestion, and they add it or not. Give the one field the act asks for: `summary` (summarise a "
                    "card), `checklist` (suggest a checklist), `card` (make a card from an image), `plan` (propose a new "
                    "board) or `image` (make a cover image: the path of the PNG, JPEG, GIF or WebP image you made). Handing it "
                    "again replaces the earlier one. "
                    "Nothing on the board changes until the Member adds it. Works only in the Run that act started."),
    "parameters": {
        "type": "object",
        "properties": {
            "summary": {"type": "string", "description": "The card's summary, in Markdown, in the card's language."},
            "checklist": {"type": "object", "description": "One checklist for the card.",
                          "properties": {"name": {"type": "string"}, "items": {"type": "array", "items": {"type": "string"},
                                                                                  "description": "At most 30 items."}},
                          "required": ["name", "items"]},
            "card": {"type": "object", "description": "The card made from the image.",
                     "properties": {"name": {"type": "string"}, "description": {"type": "string", "description": "In Markdown."}},
                     "required": ["name"]},
            "plan": {"type": "object", "description": "The board you propose: its name and its lists in order, each with its cards.",
                     "properties": {"name": {"type": "string"},
                                    "lists": {"type": "array", "description": "At most 12 lists.",
                                              "items": {"type": "object", "properties": {
                                                  "name": {"type": "string"},
                                                  "cards": {"type": "array", "description": "At most 20 cards in a list, 100 in all.",
                                                            "items": {"type": "object", "properties": {"name": {"type": "string"},
                                                                                                        "description": {"type": "string", "description": "In Markdown."}},
                                                                      "required": ["name"]}}},
                                                  "required": ["name"]}}},
                     "required": ["name", "lists"]},
            "image": {"type": "string", "description": "The path of the cover image you made, at most 10 MB."},
        },
        "required": [],
    },
}


def _db():
    from plugins.plugin_storage import plugin_db
    db = plugin_db(NAME)
    db.execute("CREATE TABLE IF NOT EXISTS plan_grants (session_id TEXT PRIMARY KEY, grant_key TEXT NOT NULL, board TEXT NOT NULL, "
               "card TEXT NOT NULL, mention TEXT NOT NULL, given REAL NOT NULL)")
    return db


def give(session_id: str, grant: str, board: str, card: str, mention: str) -> None:
    """The grant of a session's Run, in place of any it held."""
    if not GRANT.match(grant or "") or not all(ID.match(str(one or "").lower()) for one in (board, card, mention)):
        raise ValueError("not a grant")
    db = _db()
    with db:
        db.execute("DELETE FROM plan_grants WHERE given < ?", (time.time() - LONGEST_SECONDS,))
        held_mentions = {row[0] for row in db.execute("SELECT mention FROM plan_grants")}
        _forget_seen(older_than=time.time() - LONGEST_SECONDS, keep=held_mentions)
        db.execute("INSERT OR REPLACE INTO plan_grants(session_id,grant_key,board,card,mention,given) VALUES (?,?,?,?,?,?)",
                   (session_id, grant, board.lower(), card.lower(), mention.lower(), time.time()))


def end(session_id: str) -> int:
    """The grant of a session taken back; how many there were."""
    db = _db()
    with db:
        held_by = db.execute("SELECT mention FROM plan_grants WHERE session_id=?", (session_id,)).fetchone()
        if held_by:
            _forget_seen(mention=held_by[0])
        return db.execute("DELETE FROM plan_grants WHERE session_id=?", (session_id,)).rowcount


def _forget_seen(mention: str | None = None, older_than: float | None = None, keep: set | None = None) -> None:
    """The images saved for the vision tool taken away: the one of a Run that ended, or every one a Run left behind
    unused for as long as a grant lasts, never one whose Run still holds its grant (`keep`, by mention: a grant kept by
    use outlasts its image's age). A link in the folder is removed, never followed."""
    seen = _seen_folder()
    try:
        names = os.listdir(seen)
    except OSError:
        return
    for name in names:
        path = os.path.join(seen, name)
        try:
            if mention is not None and name.rsplit(".", 1)[0] != mention:
                continue
            if keep and name.rsplit(".", 1)[0] in keep:
                continue
            if older_than is not None and os.lstat(path).st_mtime >= older_than:
                continue
            os.unlink(path)
        except OSError:
            continue


def held(session_id: str):
    """The grant a session's Run carries, or None."""
    if not session_id:
        return None
    db = _db()
    row = db.execute("SELECT grant_key,board,card,mention,given FROM plan_grants WHERE session_id=?", (session_id,)).fetchone()
    if not row or row[4] < time.time() - LONGEST_SECONDS:
        return None
    with db:
        db.execute("UPDATE plan_grants SET given=? WHERE session_id=? AND grant_key=?", (time.time(), session_id, row[0]))
    return {"grant": row[0], "board": row[1], "card": row[2], "mention": row[3]}


def _answer(success: bool, **fields) -> str:
    return json.dumps({"success": success, **fields}, ensure_ascii=False)


def _ask(grant: dict, method: str, path: str, body: bytes | None = None, headers: dict | None = None):
    """One call of gtmworks's route for the tools: its status and its JSON."""
    request = urllib.request.Request(f"{ADDRESS}/api/plan-board/agent/{path}", data=body, method=method,
                                     headers={"Authorization": f"Bearer {grant['grant']}", **(headers or {})})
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
    if status in (401, 403) and reason in (None, "runEnded", "noGrant"):
        return _answer(False, error=ENDED)
    return _answer(False, error=f"gtmworks refused this ({reason or status}).")


def read_card(args: dict, **kwargs) -> str:
    grant = held(str(kwargs.get("session_id") or ""))
    if not grant:
        return _answer(False, error=NO_GRANT)
    status, read = _ask(grant, "GET", f"card?board={urllib.parse.quote(grant['board'])}")
    if status != 200 or not isinstance(read, dict):
        return _refusal(status, read)
    # A card made from an image (#1385): the image saved for the Agent's vision tool.
    if read.get("act") == "card" and isinstance(read.get("image"), dict):
        read = _seen_image(grant, read)
    return _answer(True, **read)


def read_board(args: dict, **kwargs) -> str:
    grant = held(str(kwargs.get("session_id") or ""))
    if not grant:
        return _answer(False, error=NO_GRANT)
    status, read = _ask(grant, "GET", f"board?board={urllib.parse.quote(grant['board'])}")
    return _answer(True, board=read) if status == 200 and isinstance(read, dict) else _refusal(status, read)


def _work_file(path):
    """A file of the Company's work folder by the path the Agent names it by (``_file_under``)."""
    return _file_under(path, WORK, WORK_HERE)


def _file_under(path, named_root, root_here):
    """A file of the Company's work folder by the path the Agent names it by, read where the Engine reads it: its name
    and its bytes, or None for any other path, a folder, a link anywhere on its way, or a file too large. Each folder on
    the way is opened in the one before it and the file in the last, none of them through a link, and the bytes are read
    from the file so opened: a link put in its place after it was named reaches nothing."""
    if not isinstance(path, str) or not path.strip():
        return None
    named = pathlib.PurePosixPath(path.strip())
    if not named.is_absolute():
        named = pathlib.PurePosixPath(named_root) / named
    root = pathlib.PurePosixPath(named_root).parts
    parts = named.parts[len(root):]
    if named.parts[:len(root)] != root or not parts or any(part in (".", "..") for part in parts):
        return None
    opened = []
    try:
        folder = os.open(root_here, os.O_RDONLY | os.O_DIRECTORY)
        opened.append(folder)
        for part in parts[:-1]:
            folder = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=folder)
            opened.append(folder)
        file = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | getattr(os, "O_NONBLOCK", 0), dir_fd=folder)
        opened.append(file)
        found = os.fstat(file)
        if not stat.S_ISREG(found.st_mode) or found.st_size > LARGEST_FILE:
            return None
        data, left = [], LARGEST_FILE + 1
        while left > 0:
            chunk = os.read(file, min(left, 1024 * 1024))
            if not chunk:
                break
            data.append(chunk)
            left -= len(chunk)
        data = b"".join(data)
        return None if len(data) > LARGEST_FILE else (parts[-1], data)
    except OSError:
        return None
    finally:
        for one in reversed(opened):
            os.close(one)


def comment(args: dict, **kwargs) -> str:
    grant = held(str(kwargs.get("session_id") or ""))
    if not grant:
        return _answer(False, error=NO_GRANT)
    text = str(args.get("text") or "").strip()
    if not text:
        return _answer(False, error="Write the comment's text.")
    asked = args.get("files") or []
    if not isinstance(asked, list) or len(asked) > MOST_FILES:
        return _answer(False, error=f"Attach at most {MOST_FILES} files, as a list of paths.")
    # Every file read before the comment is written: one that cannot be read is said before anything is written.
    files = []
    for path in asked:
        found = _work_file(path)
        if not found:
            return _answer(False, error=f"{path} is not a file of the work folder of at most 10 MB.")
        files.append(found)
    body = json.dumps({"body": text, "board": grant["board"], "card": grant["card"]}).encode()
    status, made = _ask(grant, "POST", "comments", body, {"Content-Type": "application/json"})
    if status != 201 or not isinstance(made, dict) or not ID.match(str(made.get("id") or "")):
        return _refusal(status, made)
    attached, failed = [], []
    for name, data in files:
        kind = mimetypes.guess_type(name)[0] or "application/octet-stream"
        status, read = _ask(grant, "POST", f"comments/{made['id']}/files", data,
                            {"Content-Type": kind, "X-Plan-Board-Upload": urllib.parse.quote(name)})
        (attached if status == 201 else failed).append(name)
    return _answer(not failed, comment=made["id"], attached=attached,
                   **({"error": f"The comment was written, but these files were not attached: {', '.join(failed)}."} if failed else {}))


def _image_file(path):
    """An image the Agent made, by its path: in the work folder or the home of the profile its Run is on (where the
    Engine's image tool keeps what it made for it), never another profile's or the Engine's shared folders; read as a
    work folder's file is, with its type read from its first bytes; None for anything that is not one."""
    named = str(path or "").strip()
    found = None
    home = _profile_home()
    for named_root, root_here in ((WORK, WORK_HERE), (home, home)):
        if named.startswith(named_root.rstrip("/") + "/") or (named_root == WORK and not named.startswith("/")):
            found = _file_under(named, named_root, root_here)
            if found:
                break
    if not found:
        return None
    name, data = found
    kind = next((kind for start, kind in IMAGE_STARTS if data.startswith(start)), None)
    if not kind and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "image/webp"
    return (name, data, kind) if kind else None


def _profile_home() -> str:
    """The home of the profile the Run is on (the pinned Engine's get_hermes_home)."""
    try:
        from hermes_constants import get_hermes_home
        return str(get_hermes_home())
    except ImportError:
        return ENGINE_DATA


def _seen_folder() -> str:
    """Where the image a card is made from is saved for the Agent's vision tool: a media cache of the profile's own home,
    the only place the Engine's vision tool reads on a host path when the Agent's commands run in a sandbox."""
    try:
        from hermes_constants import get_hermes_home
        return os.path.join(str(get_hermes_home()), "cache", "gtmworks-plan-images")
    except ImportError:
        return os.path.join(tempfile.gettempdir(), "gtmworks-plan-images")


def _seen_image(grant: dict, read: dict) -> dict:
    """The image a card is made from, saved where the Agent's vision tool reads it: its path in the read."""
    request = urllib.request.Request(f"{ADDRESS}/api/plan-board/agent/image", method="GET",
                                     headers={"Authorization": f"Bearer {grant['grant']}"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = response.read(LARGEST_FILE + 1)
    except (urllib.error.URLError, OSError, ValueError):
        return {**read, "image": {"error": UNREACHABLE}}
    if len(data) > LARGEST_FILE:
        return {**read, "image": {"error": "The image is too large to read."}}
    kind = str((read.get("image") or {}).get("type") or "")
    extension = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}.get(kind, "img")
    # Saved in a folder of the Engine's own, never through a link put in its place, and read by its owner alone.
    seen = _seen_folder()
    path = os.path.join(seen, f"{grant['mention']}.{extension}")
    try:
        os.makedirs(seen, mode=0o700, exist_ok=True)
        found = os.lstat(seen)
        if not stat.S_ISDIR(found.st_mode) or found.st_uid != os.getuid():
            return {**read, "image": {"error": "The image could not be saved to read."}}
        os.chmod(seen, 0o700)
        saved = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
        try:
            os.write(saved, data)
        finally:
            os.close(saved)
    except OSError:
        return {**read, "image": {"error": "The image could not be saved to read."}}
    return {**read, "image": {"type": kind, "path": path}}


def suggest(args: dict, **kwargs) -> str:
    grant = held(str(kwargs.get("session_id") or ""))
    if not grant:
        return _answer(False, error=NO_GRANT)
    if args.get("image"):
        found = _image_file(args.get("image"))
        if not found:
            return _answer(False, error=f"{args.get('image')} is not a PNG, JPEG, GIF or WebP image of at most 10 MB you made.")
        name, data, kind = found
        status, read = _ask(grant, "POST", "suggestion/image", data, {"Content-Type": kind, "X-Plan-Board-Upload": urllib.parse.quote(name)})
        return _answer(True, suggested="image") if status == 201 else _refusal(status, read)
    body = {key: args[key] for key in ("summary", "checklist", "card", "plan") if args.get(key) not in (None, "", {})}
    if len(body) != 1:
        return _answer(False, error="Give exactly one of summary, checklist, card, plan or image: the one the act asks for.")
    status, read = _ask(grant, "POST", "suggestion", json.dumps({**body, "board": grant["board"]}).encode(), {"Content-Type": "application/json"})
    return _answer(True, suggested=next(iter(body))) if status == 201 else _refusal(status, read)


def register(ctx) -> None:
    """The tools, on every Agent's profile: any Agent may be mentioned on a Plan card, and the main Agent asked an AI act."""
    ctx.register_tool(name=CARD_TOOL, toolset="gtmworks", schema=CARD_SCHEMA, handler=read_card, description=CARD_SCHEMA["description"])
    ctx.register_tool(name=BOARD_TOOL, toolset="gtmworks", schema=BOARD_SCHEMA, handler=read_board, description=BOARD_SCHEMA["description"])
    ctx.register_tool(name=COMMENT_TOOL, toolset="gtmworks", schema=COMMENT_SCHEMA, handler=comment, description=COMMENT_SCHEMA["description"])
    ctx.register_tool(name=SUGGEST_TOOL, toolset="gtmworks", schema=SUGGEST_SCHEMA, handler=suggest, description=SUGGEST_SCHEMA["description"])
