"""An Agent at work in the Studio (lab): the Company's posts as its tools, on every Agent's profile, in any Run.

A post is a thing gtmworks keeps, not a file and not a chat message: it has a caption, channels, slides drawn in the
Company's palette, a day, and a state from idea to published. Each tool calls gtmworks's route for the Studio
(app/api/studio/agent, lib/studio/agent.mjs) with the Company's one key and the name of the profile it runs in, as the
Plan board member's tools do (board.py), so what an Agent writes carries its own name.

Every save answers with the Brand check's findings: what the Company's own rules, or a channel's, would stop. A finding
marked FIX has to go before the post can be sent for review. No tool approves or publishes: a person does both.

- ``studio_read_brand``: voice, words, rules, pillars, offerings, key dates, rhythm, and what has worked so far;
- ``studio_list_posts``, ``studio_get_post``: the calendar, and one post whole with what was said about it;
- ``studio_save_post``: a post made or changed; its slides are designed from its words unless given;
- ``studio_add_picture``: an image or video of the work folder put on a post;
- ``studio_send_for_review``, ``studio_add_note``: handed to a person, or a note left on it;
- ``studio_record_results``: what a published post brought back;
- ``studio_read_numbers``, ``studio_save_numbers``: what the marketing brought in by day and channel (spend, leads, sales,
  revenue), as an ads account or a sheet tells it, for the Company's Numbers page.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid

from . import board, plan

REASONS = {
    "notAnAgent": "gtmworks does not know this profile as an Agent of a Company.",
    "missing": "That post is not there. List the posts and use an id it gives.",
    "changed": "Someone changed the post since you read it. This is the post now: fold your change into it and save again with its `revision`.",
    "findings": "The post still breaks a rule. Fix every line below with studio_save_post, then send it again.",
    "postMoved": "The post is not in a state for that: only an idea, a draft or a post sent back can be sent, and only a published post has results.",
    "postEmpty": "The post has no words yet.",
    "invalid": "gtmworks could not use what you gave.",
}



def _ask(method: str, path: str, session: str, body=None):
    raw = isinstance(body, bytes)
    data = body if raw or body is None else json.dumps(body, ensure_ascii=False).encode()
    sent = {"Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}", "X-Gtmworks-Profile": board._profile(),
            **({"X-Gtmworks-Session": session} if board.SESSION.match(session or "") else {}),
            **({"Content-Type": "application/octet-stream" if raw else "application/json"} if data is not None else {})}
    request = urllib.request.Request(f"{plan.ADDRESS}/api/studio/agent/{path}", data=data, method=method, headers=sent)
    try:
        with urllib.request.urlopen(request, timeout=60 if raw else 30) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b"null")
        except ValueError:
            return error.code, None
    except (urllib.error.URLError, OSError, ValueError):
        return None, None


def _said(answer) -> str:
    status, read = answer
    if status == 200 and isinstance(read, dict):
        return json.dumps({"success": True, **read}, ensure_ascii=False)
    if status is None or status >= 500:
        return json.dumps({"success": False, "error": board.UNREACHABLE}, ensure_ascii=False)
    read = read if isinstance(read, dict) else {}
    reason = read.pop("error", None)
    why = read.pop("why", None)
    return json.dumps({"success": False, "error": why or REASONS.get(reason) or f"gtmworks refused this ({reason or status}).",
                       "reason": reason or status, **read}, ensure_ascii=False)


def _post(args: dict) -> str | None:
    return board._id(args.get("post"))


NO_POST = json.dumps({"success": False, "error": "Name the post by its id, as studio_list_posts gives it."})


def read_brand(args: dict, **kwargs) -> str:
    return _said(_ask("GET", "brand", board._session(kwargs)))


def list_posts(args: dict, **kwargs) -> str:
    asked = {key: str(args[key]) for key in ("from", "to", "status") if args.get(key)}
    return _said(_ask("GET", "posts" + (f"?{urllib.parse.urlencode(asked)}" if asked else ""), board._session(kwargs)))


def get_post(args: dict, **kwargs) -> str:
    post = _post(args)
    return _said(_ask("GET", f"posts/{post}", board._session(kwargs))) if post else NO_POST


FIELDS = ("title", "caption", "captions", "channels", "format", "pillar", "offering", "link", "notes", "day", "time", "slides", "design", "revision")


def save_post(args: dict, **kwargs) -> str:
    session = board._session(kwargs)
    given = {key: args[key] for key in FIELDS if key in args}
    if not given:
        return json.dumps({"success": False, "error": "Say what to save: a caption, a title, a day."})
    if args.get("post"):
        post = _post(args)
        return _said(_ask("PATCH", f"posts/{post}", session, given)) if post else NO_POST
    # The same new post asked again in one Run is the same post: its id is made from the Run and what it holds.
    key = uuid.uuid5(uuid.NAMESPACE_URL, json.dumps([session, board._profile(), given], ensure_ascii=False, sort_keys=True)) if session else uuid.uuid4()
    return _said(_ask("POST", "posts", session, {**given, "key": str(key)}))


def add_picture(args: dict, **kwargs) -> str:
    post = _post(args)
    if not post:
        return NO_POST
    found = plan._work_file(args.get("path"))
    if not found:
        return json.dumps({"success": False, "error": f"{args.get('path')} is not a file of the work folder of at most 10 MB."}, ensure_ascii=False)
    slide = args.get("slide")
    return _said(_ask("POST", f"posts/{post}/picture" + (f"?slide={slide}" if isinstance(slide, int) and slide > 0 else ""), board._session(kwargs), found[1]))


def send_for_review(args: dict, **kwargs) -> str:
    post = _post(args)
    return _said(_ask("POST", f"posts/{post}/send", board._session(kwargs), {"note": str(args.get("note") or "")})) if post else NO_POST


def add_note(args: dict, **kwargs) -> str:
    post = _post(args)
    return _said(_ask("POST", f"posts/{post}/notes", board._session(kwargs), {"text": str(args.get("text") or "")})) if post else NO_POST


COUNTS = ("reach", "likes", "comments", "saves", "shares", "clicks")


def record_results(args: dict, **kwargs) -> str:
    post = _post(args)
    return _said(_ask("PUT", f"posts/{post}/numbers", board._session(kwargs), {key: args[key] for key in COUNTS if key in args})) if post else NO_POST


def read_numbers(args: dict, **kwargs) -> str:
    since = str(args.get("since") or "")
    return _said(_ask("GET", "results" + (f"?{urllib.parse.urlencode({'since': since})}" if since else ""), board._session(kwargs)))


def save_numbers(args: dict, **kwargs) -> str:
    session, days = board._session(kwargs), args.get("days")
    key = uuid.uuid5(uuid.NAMESPACE_URL, json.dumps([session, board._profile(), days], sort_keys=True)) if session else uuid.uuid4()
    return _said(_ask("POST", "results", session, {"days": days, "key": str(key)}))


POST = {"type": "string", "description": "The post's id, as studio_list_posts gives it."}
DAY = {"type": "string", "description": "YYYY-MM-DD in the Company's time zone."}
SLIDE = {"type": "object", "properties": {
    "layout": {"type": "string", "description": "One of `slideLayouts` in studio_read_brand."},
    "title": {"type": "string"}, "body": {"type": "string"}, "kicker": {"type": "string", "description": "A short line above the title."},
    "items": {"type": "array", "items": {"type": "string"}, "description": "For a list or steps layout."},
    "art": {"type": "string", "description": "One of `slideArts` in studio_read_brand."}}}
SCHEMAS = {
    "studio_read_brand": ("Read this before writing anything the public will see: how the Company sounds, the words and rules a post keeps to, "
                          "its content pillars and offerings with their keys, its key dates and rhythm, and what has worked best so far.", {}, []),
    "studio_list_posts": ("List the posts of the Company's content calendar: each with its id, title, state (idea, draft, review, changes, "
                          "approved, published), day, pillar, format and channels.",
                          {"from": DAY, "to": DAY, "status": {"type": "string", "enum": ["idea", "draft", "review", "changes", "approved", "published"]}}, []),
    "studio_get_post": ("Read one post whole: its captions, slides, what the Brand check finds, and what people said about it. Read it before you change it.",
                        {"post": POST}, ["post"]),
    "studio_save_post": ("Make a post in the Company's calendar, or change one (`post`). Only the fields you give change. The slides are drawn from "
                         "the caption in the Company's own colours; give `slides` to word them yourself, or `design: true` to draw them again. "
                         "The answer's `findings` are what the Company's rules or a channel would stop: change every line marked FIX and save again.",
                         {"post": {**POST, "description": "The post to change; leave it out to make a new one."},
                          "title": {"type": "string", "description": "A short working name people see in the calendar."},
                          "caption": {"type": "string", "description": "The post's words as the reader sees them, its hashtags included."},
                          "captions": {"type": "object", "description": "A channel's own words where they differ, by channel."},
                          "channels": {"type": "array", "items": {"type": "string"}, "description": "From `channels` in studio_read_brand."},
                          "format": {"type": "string", "description": "From `formats` in studio_read_brand."},
                          "pillar": {"type": "string", "description": "A pillar's key."}, "offering": {"type": "string", "description": "An offering's key."},
                          "link": {"type": "string"}, "notes": {"type": "string", "description": "The angle, for the people who work on the post; never published."},
                          "day": {**DAY, "description": "YYYY-MM-DD in the Company's time zone; empty takes it off the calendar."}, "time": {"type": "string", "description": "HH:MM, 24 hours."},
                          "slides": {"type": "array", "items": SLIDE, "description": "The whole set, in order."}, "design": {"type": "boolean"},
                          "revision": {"type": "integer", "description": "The post's revision as you read it, so a person's newer change is never written over."}}, []),
    "studio_add_picture": ("Put an image (or a video) from the Company's work folder on a post, on the slide you number from 1, or on the first slide without one.",
                           {"post": POST, "path": {"type": "string", "description": "A file under /work, at most 10 MB."}, "slide": {"type": "integer"}}, ["post", "path"]),
    "studio_send_for_review": ("Hand a finished post to the people who approve it. It is refused while a FIX finding is left. You never approve or publish.",
                               {"post": POST, "note": {"type": "string", "description": "What to look at, in a line."}}, ["post"]),
    "studio_add_note": ("Leave a note on a post, for the people and Agents who work on it.", {"post": POST, "text": {"type": "string"}}, ["post", "text"]),
    "studio_record_results": ("Keep what a published post brought back, as the channel counts it.",
                              {"post": POST, **{name: {"type": "integer"} for name in COUNTS}}, ["post"]),
    "studio_read_numbers": ("Read what the Company's marketing brought in, one row a channel a day: spend, leads, sales, revenue, reach and clicks, with the month's goals. "
                            "A figure left out was never given; it is not zero.", {"since": {**DAY, "description": "YYYY-MM-DD; 200 days back when left out."}}, []),
    "studio_save_numbers": ("Keep what the marketing brought in, as the ads account, the analytics or the sheet you read tells it: one row a channel a day, its campaigns "
                            "added together. Only figures you read; leave out what you do not know, and never estimate one. A row kept again replaces the figures it gives. "
                            "A person sees your name beside them and can take them back.",
                            {"days": {"type": "array", "items": {"type": "object", "properties": {
                                "day": DAY, "channel": {"type": "string", "description": "instagram, facebook, tiktok, google, youtube, snapchat, linkedin, x, whatsapp, email, website, referral, or a name of your own."},
                                "spend": {"type": "number", "description": "In the Company's currency."}, "leads": {"type": "integer"}, "sales": {"type": "integer"},
                                "revenue": {"type": "number"}, "reach": {"type": "integer"}, "clicks": {"type": "integer"}}, "required": ["day", "channel"]}}}, ["days"]),
}
HANDLERS = {
    "studio_read_brand": read_brand, "studio_list_posts": list_posts, "studio_get_post": get_post, "studio_save_post": save_post,
    "studio_add_picture": add_picture, "studio_send_for_review": send_for_review, "studio_add_note": add_note, "studio_record_results": record_results,
    "studio_read_numbers": read_numbers, "studio_save_numbers": save_numbers,
}
TOOLS = tuple(SCHEMAS)


def register(ctx) -> None:
    """The Studio's tools, on every Agent's profile: any Agent may write a post, none may approve one."""
    for name, (description, properties, required) in SCHEMAS.items():
        schema = {"name": name, "description": description, "parameters": {"type": "object", "properties": properties, "required": required}}
        ctx.register_tool(name=name, toolset="gtmworks", schema=schema, handler=HANDLERS[name], description=description)
