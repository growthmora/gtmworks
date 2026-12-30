"""The words of a person's own Conversations, found however many others' sessions on their Agent hold the same words.

The Engine's search route (GET /api/sessions/search, hermes_cli/web_routers/sessions.py `search_sessions`) searches
every session of the profile and answers its 100 best, with no pager and no way to name sessions. A Company's people share
its Agents, so a common word's 100 best were other people's and Routines' within weeks, and a person's own Conversation that
said it was told as not found. This is the same search, by the Engine's own `search_messages` with the words made prefixes
as the route makes them, kept to the sessions asked for (`session_ids`), so the hits of nobody else's are read. A tool's
output is not searched: gtmworks lists only what was said (lib/conversation-search.mjs).

The segments a compression left behind are searched with the session their chain now runs on (session_store.py `tip` and
`lineage`), and a hit in one belongs to that session, as the route's own answer names it.

A Team chat is everyone's who sees its Agent, so its words are asked for by themselves (`said`, #5082), each hit told with the
message it is in, as a page of the chat reads it. gtmworks draws the message by that row (lib/team-chat-search.ts): whose words they are,
under the number the chat's page gives it.

A hit in a person's own Conversation is told with its message too, for the first of them (`MESSAGES_OF`): the chat then opens at
the words, not at its end. Words an Agent wrote beside a call are drawn inside its reply's steps, under no number of their own, so
such a hit names none.

The search box asks for the words of every Agent a person is shown, in one request (`together`): asked one by one, most of the time was the
asking, and each round of requests was one more chance for a busy host to hold the answer.

This module needs no web framework: `find` and `said` are given the Engine's store, and `together` the search of one profile, so they
are tested alone."""
from __future__ import annotations

import asyncio
import itertools
import re
from typing import Awaitable, Callable

# How many sessions one ask names (one person's on one Agent, all of them), how many it is answered, and the hits of one session told: the caller leaves out a hit
# inside an Agent's tool call, so the next one of the same session may be the words it said.
MOST_ASKED = 20000
MOST_FOUND = 100
HITS_OF_ONE = 3
# How many sessions' hits are told with the message they are in: more than the search box shows of one Agent.
MESSAGES_OF = 12
# The Engine sorts every hit again for each page, so a page is large and the walk ends after `MOST_WALKED` hits.
PAGE = 1000
MOST_WALKED = 20000
SAID = ["user", "assistant"]
# A Team chat's hits: how many messages one ask is answered, the hits asked for at a time, and after how many the walk ends.
MOST_SAID = 20
SAID_PAGE = 50
SAID_WALKED = 400
# How many characters of messages one ask is answered, past its first. A message is told whole: cut short it could lose the words
# found in it, or a mark the page's own drawing reads it by.
SAID_WORDS = 400000
# How many profiles one request names, and how many are searched at a time: a search is mostly this one process's own work, and 20
# Agents took 187 ms one after another and 246 ms three at a time (#5465, the pinned image). One still searching after `PATIENCE` seconds
# gives its place to the next and runs on; one that has not ended `SECONDS` after the request came is told as not read. gtmworks waits 5 s
# for the whole answer (lib/engine/sessions.mjs searchProfiles), so `SECONDS` is under that.
MOST_PROFILES = 100
AT_ONCE = 1
PATIENCE = 0.4
SECONDS = 4.0
# What is told of it: what draws it, and neither the Agent's thinking nor a provider's own copy of the words.
SAID_FIELDS = ("id", "message_uid", "role", "content", "timestamp", "finish_reason", "platform_message_id", "display_kind",
               "display_metadata", "compacted", "display_content", "absorbed_message_uids")
# What stands before the words of a stored user row of a Team chat (lib/team-chat.ts personHead, routineWrapper;
# lib/engine/bot-chat.mjs agentHead, noticeHead): the lines of the files sent with it, then who wrote. A row that opens in no
# such way is the Engine's own, and a word in the opening is nobody's.
OPENING = re.compile(r"(?:(?:@file:[^\n]+\n)+\n)?(?:Message from [^:\n]{1,320}: ?|\[Cronjob \"[^\n]{1,200}?\" output —[^\]\n]{0,400}\]\s*|\[IMPORTANT: Background process )")
MARKED = re.compile(">>>(.+?)<<<", re.S)


# The Engine's index keeps an Arabic word as it was written, joined to its article and to what stands before it, and a
# person writes it another way: "the coffee" ending in heh was not found in one ending in teh
# marbuta, nor "ads" in "the ads". So each is asked for in the
# ways it is usually written, as the interface's own searches read it (lib/arabic-search.mjs). The Engine's query takes no
# brackets, so several words are asked for as every pairing of their ways, fewer of each the more words there are.
ARABIC = re.compile("[\u0621-\u064a]")
MARKS = re.compile("[\u064b-\u065f\u0670\u0640]")
ALEFS = "\u0627\u0623\u0625\u0622"
ARTICLE = "\u0627\u0644"
JOINED = ("", ARTICLE, "\u0628" + ARTICLE, "\u0644\u0644", "\u0648" + ARTICLE, "\u0628", "\u0644", "\u0648")
# The letters a word ends in that are written for one another, left to the prefix: teh marbuta and ha, ya and alef maqsura.
ENDINGS = "\u0629\u0647\u064a\u0649"
DIGITS = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669"
WESTERN = str.maketrans(DIGITS, "0123456789")
# How many ways one word of so many is asked for.
WAYS = {1: 32, 2: 8, 3: 4}
# The Engine reads no more of a query than its first 2,048 characters (`MAX_FTS5_QUERY_CHARS`).
LONGEST = 2000


def ways(word: str) -> list:
    """The ways a typed word is written, the one typed first."""
    word = MARKS.sub("", word)
    if not ARABIC.search(word):
        western = word.translate(WESTERN)
        return list(dict.fromkeys([word, western, western.translate(str.maketrans("0123456789", DIGITS))])) if western.isdigit() else [word]
    stem = word[2:] if word.startswith(ARTICLE) and len(word) > 4 else word
    if len(stem) > 3 and stem[-1] in ENDINGS:
        stem = stem[:-1]
    stems = [alef + stem[1:] for alef in ALEFS] if stem[0] in ALEFS else [stem]
    return list(dict.fromkeys([word, *(joined + one for joined in JOINED for one in stems)]))


def joined(asked: list) -> str:
    """The queries as one that any of them answers, as many as the Engine reads."""
    query = asked[0]
    for one in asked[1:]:
        if len(query) + len(one) + 4 > LONGEST:
            break
        query += " OR " + one
    return query


def spellings(text: str) -> list:
    """What the Engine is asked for, in turn until one is answered: the words as prefixes, an Arabic word or a number in each
    way it is written; then any one of the words, as the Engine itself asks when no message holds them all."""
    words = text.split()
    if '"' in text or "*" in text or {"AND", "OR", "NOT"} & set(words) or all(ways(word) == [word] for word in words):
        return [prefixes(text)]
    most = WAYS.get(len(words), 2 if len(words) < 6 else 1)
    written = [ways(word)[:most] for word in words]
    asked = [joined([" ".join(word + "*" for word in one) for one in itertools.product(*written)])]
    return asked + [joined([word + "*" for one in written for word in one])] if len(words) > 1 else asked


def prefixes(text: str) -> str:
    """The words as the Engine's route asks for them: each a prefix, a quoted phrase or a wildcard as it was typed."""
    return " ".join(word if word.startswith('"') or word.endswith("*") else word + "*"
                    for word in re.findall(r'"[^"]*"|\S+', text.strip()))


def find(db, text: str, sessions: list, *, limit: int, page: int = PAGE, walked: int = MOST_WALKED) -> list:
    """The best hits in the sessions named, best first, each with the name it was asked by, of `limit` sessions at most; those of the
    first sessions with the row they are in (`row`), as the chat's page reads it, unless it stands beside a call."""
    # Each part a compression left of a session, by the name the session was asked by; one asked for by its own name keeps it.
    named = {}
    for one in sessions:
        for part in db.lineage(db.tip(one)):
            named.setdefault(part, one)
    named.update((one, one) for one in sessions)
    parts = list(named)

    def walk(query: str) -> list:
        told, hits, offset = {}, [], 0
        while offset < walked:
            read = db.search(query, roles=SAID, limit=page, offset=offset, sessions=parts)
            for row in read:
                held = named[row["session_id"]]
                if told.get(held, 0) >= HITS_OF_ONE or held not in told and len(told) >= limit:
                    continue
                told[held] = told.get(held, 0) + 1
                hits.append({"session": held, "snippet": row.get("snippet") or "", "role": row.get("role"), "id": row.get("id")})
            offset += len(read)
            if len(read) < page or len(told) >= limit:
                break
        return hits

    for query in spellings(text):
        hits = walk(query)
        if hits:
            break
    first, left = set(list(dict.fromkeys(hit["session"] for hit in hits))[:MESSAGES_OF]), SAID_WORDS
    for hit in hits:
        row = db.message(db.landing(hit["session"]), hit["id"]) if hit["id"] is not None and hit["session"] in first else None
        del hit["id"]
        if row is None or row.get("tool_calls") or len(str(row.get("content"))) > left:
            continue
        left -= len(str(row.get("content")))
        hit["row"] = row
    return hits


def _said_words(row) -> str:
    """What a stored message says: nothing for a row the Engine wrote for itself, or an Agent's that made a call."""
    content = row.get("content")
    if isinstance(content, list):
        content = "".join(part["text"] for part in content if isinstance(part, dict) and isinstance(part.get("text"), str))
    if not isinstance(content, str):
        return ""
    if row.get("role") == "assistant":
        return "" if row.get("tool_calls") else content
    opening = OPENING.match(content)
    return content[opening.end():] if opening else ""


def said(db, text: str, chat: str, *, most: int = MOST_SAID, page: int = SAID_PAGE, walked: int = SAID_WALKED) -> list:
    """The best hits in one Team chat, those before its compressions among them, each with the Engine's snippet and the message
    it is in, `most` at most and `SAID_WORDS` of them."""
    landed = db.landing(chat)
    sessions = db.lineage(landed)
    for query in spellings(text):
        found, offset, told = [], 0, 0
        while offset < walked and len(found) < most:
            read = db.search(query, roles=SAID, limit=page, offset=offset, sessions=sessions)
            for hit in read:
                row = db.message(landed, hit["id"])
                if row is None:
                    continue
                words, snippet = _said_words(row).casefold(), hit.get("snippet") or ""
                if not any(one.casefold() in words for one in MARKED.findall(snippet)):
                    continue
                told += len(words)
                if found and told > SAID_WORDS:
                    return found
                found.append({"snippet": snippet, "row": row})
                if len(found) == most:
                    break
            offset += len(read)
            if len(read) < page:
                break
        if found:
            return found
    return []


async def together(asked: list, search: Callable[[object], Awaitable[dict]], *, at_once: int = AT_ONCE, patience: float = PATIENCE,
                   seconds: float = SECONDS) -> list:
    """`search(one)` of each asked, in the order asked; None for one that did not end in time, which holds back no other. `search`
    says its own failure in its answer."""
    places = asyncio.Semaphore(at_once)

    async def one(each) -> dict:
        async with places:
            # Never cancelled: a search runs on a worker thread, which nothing can stop.
            running = asyncio.ensure_future(search(each))
            await asyncio.wait({running}, timeout=patience)
        return await asyncio.shield(running)

    tasks = [asyncio.ensure_future(one(each)) for each in asked]
    ended, late = await asyncio.wait(tasks, timeout=seconds)
    for task in late:
        task.cancel()
    return [task.result() if task in ended else None for task in tasks]
