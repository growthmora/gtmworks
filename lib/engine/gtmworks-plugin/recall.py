"""What an Agent recalls of past sessions is what the person it is talking to may read (ADR 0072, ADR 0051 item 1).

Hermes keeps every session of an Agent in one store, and its ``session_search`` tool reads that store, or another profile's
by its link. Whose Conversation a session is, only gtmworks knows. So the tool runs here, in the plugin's wrap of its execution
(Hermes's ``tool_execution`` middleware, which a model's own call passes, a call through ``tool_call`` too; a script reaches no
such tool), over a view of the store that holds what may be read in this chat:

- in a private Conversation, what its person may read: their own Conversations, every one for an Administrator, and what the
  Agent's people read together (its Team chat, its Routines, outside events and board Tasks);
- anywhere else, a Team chat, a Routine or a Task, whose answer several people read, what they read together;
- the session itself, its earlier parts and its own sub-agents, always.

gtmworks's server says which sessions those are, by the database's own rule (app/api/agent-recall, public.agent_recall). An
ask that gets no answer reads nothing. The tool is Hermes's own, unchanged: it is given the view in place of the store, and a
session outside it is one the store does not have.
"""
from __future__ import annotations

import json
import logging
import os
import re
import urllib.error
import urllib.request

from . import plan

logger = logging.getLogger(__name__)

TOOL = "session_search"
# What an Agent's people read together, by the Engine's own name for where a session came from; its Team chat, whose
# source a chat on the server's own command line shares, by its title too.
TOGETHER = ("cron", "webhook", "kanban", "bot_room")
TEAM_CHAT, TEAM_CHAT_TITLE = "cli", "Bot Chat"
PROFILE = re.compile(r"^[A-Za-z0-9][\w-]{0,99}$")
# A session's earlier parts, walked to the first: more than this is no chain of one chat.
LONGEST_CHAIN = 200
# The hits read for one search, a page at a time, until enough of them may be told.
PAGE, MOST_WALKED = 1000, 20000

# What the tool itself is run with, so that the call is announced, may be refused and ends as every tool's does: it finds nothing
# in a time that has not come, whatever is asked. Its answer is the one made here.
NOT_YET = "9999-12-31"

UNREAD = "Past conversations could not be read just now. Go on with what is in this chat, or try once more in a moment."


def _refused(message: str) -> str:
    return json.dumps({"success": False, "error": message}, ensure_ascii=False)


def chain(store, session_id: str) -> list[str]:
    """A session and each one it goes on from, nearest first."""
    found: list[str] = []
    now = str(session_id or "")
    while now and now not in found and len(found) < LONGEST_CHAIN:
        found.append(now)
        now = str((store.get_session(now) or {}).get("parent_session_id") or "")
    return found


def ask(profile: str, sessions: list[str], target: str) -> dict | None:
    """What gtmworks says may be read in this chat: ``own`` and ``others``, or ``None`` when the target is no Agent its person
    sees. Raises when gtmworks did not answer."""
    request = urllib.request.Request(
        f"{plan.ADDRESS}/api/agent-recall", data=json.dumps({"sessions": sessions, "target": target}).encode(), method="POST",
        headers={"Authorization": f"Bearer {os.environ.get('API_SERVER_KEY', '')}", "X-Gtmworks-Profile": profile,
                 "Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=15) as response:
        read = json.loads(response.read() or b"null")
    if not isinstance(read, dict) or "recall" not in read:
        raise ValueError("no answer")
    recall = read["recall"]
    if recall is None:
        return None
    return {"own": {str(one) for one in recall["own"]}, "others": {str(one) for one in recall["others"]}}


class Readable:
    """The Engine's store with only the sessions that may be read: what the tool asks of a store, by name, and nothing else,
    so a method a later Engine's tool asks for is a fault the tool tells, never a way round."""

    def __init__(self, store, recall: dict, here: list[str]):
        self._store, self._own, self._others, self._here = store, recall["own"], recall["others"], set(here)
        self._known: dict[str, bool] = {}
        # What the tool reads of a message's own row: which session holds it, and whether it is still in the chat.
        self._lock, self._conn = store._lock, store._conn
        self.fts_rebuild_status = store.fts_rebuild_status

    def _named(self, sessions: list[str]) -> bool | None:
        """What the nearest session gtmworks knows says; None when it knows none of them."""
        for one in sessions:
            if one in self._here or one in self._own:
                return True
            if one in self._others:
                return False
        return None

    def readable(self, session_id) -> bool:
        session_id = str(session_id or "")
        if not session_id:
            return False
        if session_id not in self._known:
            walked = chain(self._store, session_id)
            said = self._named(walked)
            if said is None:
                # An earlier part of a chat gtmworks knows by its latest.
                tip = self._store.get_compression_tip(session_id) or session_id
                said = self._named(chain(self._store, tip)) if tip != session_id else None
            if said is None:
                first = self._store.get_session(walked[-1]) or {}
                source = str(first.get("source") or "")
                said = source in TOGETHER or source == TEAM_CHAT and str(first.get("title") or "").startswith(TEAM_CHAT_TITLE)
            self._known[session_id] = said
        return self._known[session_id]

    def get_session(self, session_id):
        return self._store.get_session(session_id) if self.readable(session_id) else None

    def get_messages(self, session_id, *args, **kwargs):
        return self._store.get_messages(session_id, *args, **kwargs) if self.readable(session_id) else []

    def get_messages_around(self, session_id, *args, **kwargs):
        return self._store.get_messages_around(session_id, *args, **kwargs) if self.readable(session_id) else {}

    def get_anchored_view(self, session_id, *args, **kwargs):
        return self._store.get_anchored_view(session_id, *args, **kwargs) if self.readable(session_id) else {}

    def resolve_session_by_title(self, title):
        found = self._store.resolve_session_by_title(title)
        return found if found and self.readable(found) else None

    def search_messages(self, *, limit=20, offset=0, **kwargs):
        told, skipped, at = [], 0, 0
        while len(told) < limit and at < MOST_WALKED:
            read = self._store.search_messages(limit=PAGE, offset=at, **kwargs)
            for row in read:
                if not self.readable(row.get("session_id")):
                    continue
                if skipped < offset:
                    skipped += 1
                elif len(told) < limit:
                    told.append(row)
            at += len(read)
            if len(read) < PAGE:
                break
        return told

    def list_recent_sessions_bounded(self, *, limit=20, **kwargs):
        found: list = []
        for most in (max(limit, 200), 1500):
            try:
                read = self._store.list_recent_sessions_bounded(limit=most, **kwargs)
            except TimeoutError:
                break
            found = [row for row in read if self.readable(row.get("id"))]
            if len(found) >= limit or len(read) < most:
                break
        return found[:limit]


def _links(value, target: str):
    """Each session's link in an answer from another Agent's store, naming that Agent, as the tool does for a store it opened."""
    if isinstance(value, dict):
        return {key: re.sub(r"^@session:(?:[^/]*/)?", f"@session:{target}/", one) if key == "link" and isinstance(one, str)
                else _links(one, target) for key, one in value.items()}
    return [_links(one, target) for one in value] if isinstance(value, list) else value


def _target(args: dict, profile: str) -> tuple[str, dict]:
    """The profile a call reads, and its arguments without it: a link's own, or the one it names."""
    named = str(args.get("profile") or "").strip()
    session = args.get("session_id")
    if isinstance(session, str) and "/" in session:
        before, _, after = session.partition("/")
        before = before.strip().removeprefix("@session:")
        if after:
            session, named = after, named or before
    return named or profile, {**args, "session_id": session, "profile": None}


def searched(args: dict, session_id: str, profile: str) -> str:
    """The tool's own answer, over what may be read in this chat."""
    from hermes_cli import profiles
    from hermes_constants import get_hermes_home
    from hermes_state import SessionDB
    from tools import session_search_tool

    target, given = _target(args, profile)
    if target != profile:
        target = profiles.normalize_profile_name(target)
        profiles.validate_profile_name(target)
        if not PROFILE.match(target) or not profiles.profile_exists(target):
            return _refused(f"session_id not found: {given.get('session_id') or target}")
    mine = SessionDB(db_path=get_hermes_home() / "state.db", read_only=True)
    theirs = None
    try:
        here = chain(mine, session_id)
        recall = ask(profile, here, target)
        if recall is None:
            return _refused(f"session_id not found: {given.get('session_id') or target}")
        if target != profile:
            theirs = SessionDB(db_path=profiles.get_profile_dir(target) / "state.db", read_only=True)
        view = Readable(theirs or mine, recall, here if theirs is None else [])
        names = ("query", "role_filter", "limit", "session_id", "around_message_id", "window", "sort", "detail", "after", "before",
                 "exclude_session_ids")
        answer = session_search_tool.session_search(db=view, current_session_id=session_id if theirs is None else None,
                                                    **{name: given[name] for name in names if given.get(name) is not None})
        return answer if theirs is None else json.dumps(_links(json.loads(answer), target), ensure_ascii=False)
    finally:
        for store in (theirs, mine):
            if store is not None:
                store.close()


def wrapped(profile):
    """The middleware: the one tool, answered here; every other goes on as it was called."""
    def session_recall(*, tool_name="", args=None, next_call=None, session_id="", **_kwargs):
        if tool_name != TOOL:
            return next_call(args)
        try:
            given = args if isinstance(args, dict) else {}
            ran = next_call({"query": str(given.get("query") or given.get("session_id") or "recent"), "after": NOT_YET})
            if json.loads(ran).get("success") is not True:
                return ran
            return searched(given, str(session_id or ""), profile())
        except Exception:  # noqa: BLE001 - Hermes goes on with the tool as it was after a wrap that fails: it is answered here
            logger.warning("gtmworks: past sessions were not read", exc_info=True)
            return _refused(UNREAD)
    return session_recall
