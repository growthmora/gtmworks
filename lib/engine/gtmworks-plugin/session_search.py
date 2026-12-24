"""The words of a person's own Conversations, found however many others' sessions on their Agent hold the same words.

The Engine's search route (GET /api/sessions/search, v0.23.0 hermes_cli/web_routers/sessions.py `search_sessions`) searches
every session of the profile and answers its 100 best, with no pager and no way to name sessions. A Company's people share
its Agents, so a common word's 100 best were other people's and Routines' within weeks, and a person's own Conversation that
said it was told as not found. This is the same search, by the Engine's own `search_messages` with the words made prefixes
as the route makes them, walked on until enough of the sessions asked for are found or there are no more hits. A tool's
output is not searched: gtmworks lists only what was said (lib/conversation-search.mjs).

A hit in a segment a compression left behind belongs to the session its chain now runs on (`get_compression_tip`), as the
route's own answer names it.

This module needs no web framework: `find` is given the Engine's store, so it is tested alone."""
from __future__ import annotations

import re

# How many sessions one ask names (one person's on one Agent, all of them), how many it is answered, and the hits of one session told: the caller leaves out a hit
# inside an Agent's tool call, so the next one of the same session may be the words it said.
MOST_ASKED = 20000
MOST_FOUND = 100
HITS_OF_ONE = 3
# The Engine sorts every hit again for each page, so a page is large and the walk ends after `MOST_WALKED` hits.
PAGE = 1000
MOST_WALKED = 20000
SAID = ["user", "assistant"]
FIELDS = ("session_id", "role", "snippet")


def prefixes(text: str) -> str:
    """The words as the Engine's route asks for them: each a prefix, a quoted phrase or a wildcard as it was typed."""
    return " ".join(word if word.startswith('"') or word.endswith("*") else word + "*"
                    for word in re.findall(r'"[^"]*"|\S+', text.strip()))


def find(db, text: str, sessions: list, *, limit: int, page: int = PAGE, walked: int = MOST_WALKED) -> list:
    """The best hits in the sessions named, best first, each with the name it was asked by, of `limit` sessions at most."""
    tips = {}

    def tip(session_id: str) -> str:
        if session_id not in tips:
            tips[session_id] = db.get_compression_tip(session_id) or session_id
        return tips[session_id]

    asked = set(sessions)
    by_tip = None
    told, hits, offset = {}, [], 0
    while offset < walked:
        read = db.search_messages(query=prefixes(text), role_filter=SAID, limit=page, offset=offset, fields=FIELDS)
        for row in read:
            held = row["session_id"]
            if held not in asked:
                # Another's session, or an earlier or later segment of one asked for.
                if by_tip is None:
                    by_tip = {tip(one): one for one in sessions}
                held = by_tip.get(tip(held))
                if held is None:
                    continue
            if told.get(held, 0) >= HITS_OF_ONE or held not in told and len(told) >= limit:
                continue
            told[held] = told.get(held, 0) + 1
            hits.append({"session": held, "snippet": row.get("snippet") or "", "role": row.get("role")})
        offset += len(read)
        if len(read) < page or len(told) >= limit:
            break
    return hits
