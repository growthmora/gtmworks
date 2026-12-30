"""What this plugin takes from an Engine's session store, in one place (#4864).

Hermes keeps every session behind a storage interface (``persistence``, opened by ``persistence_assembly``): a handle on one
profile's store, with its verbs under ``sessions``, ``messages``, ``lineage`` and ``search``, which answer typed records.
gtmworks's reads work on rows as Hermes's own HTTP routes answer them, so ``Store`` puts each verb used here beside the
record's own row (``as_session_row``, ``as_list_row``, ``as_wire_row``, ``as_cron_row``), and every read and write of a
store goes through here but recall.py's, which stands in the interface's place for Hermes's own search tool. A read gtmworks makes that the interface has no verb for (the newest words of many sessions, which of
them name a file, which row holds a message now) is SQL on the store's own file, opened read-only (``reading``); nothing is
ever written that way.

This module needs no web framework, and imports Hermes only as a verb is called, so what takes a ``Store`` is tested with a
stand-in of it."""
from __future__ import annotations

import contextlib
import pathlib
import sqlite3


class Store:
    """One profile's store, over the handle Hermes opened on it."""

    def __init__(self, held) -> None:
        self._held = held

    @property
    def home(self) -> pathlib.Path:
        return pathlib.Path(self._held.scope.profile_dir)

    @contextlib.contextmanager
    def reading(self):
        """A read-only connection on the store's file, whose rows are read by name or place."""
        from persistence_assembly import store_location
        conn = sqlite3.connect(f"{pathlib.Path(store_location(self._held.scope)).as_uri()}?mode=ro", uri=True, timeout=5)
        try:
            conn.row_factory = sqlite3.Row
            yield conn
        finally:
            conn.close()

    def session(self, session_id: str) -> dict | None:
        """The row of exactly this id."""
        found = self._held.sessions.get(session_id)
        return None if found is None else found.as_session_row()

    def titled(self, title: str) -> dict | None:
        found = self._held.sessions.get_by_title(title)
        return None if found is None else found.as_session_row()

    def landing(self, session_id: str) -> str:
        """The session a resume of this one loads, where its next Turn is written. Hermes passes over a sub-agent's row by the
        fact kept as it was made (``created_source``), whatever became of its mark (#3534, #3558)."""
        return str(self._held.lineage.resolve_resume_target(session_id))

    def tip(self, session_id: str) -> str:
        """The live end of the session's compression chain."""
        return str(self._held.lineage.tip(session_id))

    def lineage(self, session_id: str) -> list[str]:
        """The sessions a read of this one with its compression ancestors joins, oldest first."""
        return [str(one) for one in self._held.lineage.resume_lineage_ids(session_id)]

    def messages(self, session_id: str, *, limit: int | None = None, offset: int = 0, compacted: bool = True,
                 ancestors: bool = True) -> list[dict]:
        """The session's newest messages after `offset`, in the order they were written: with those a compaction archived, and
        with its compression ancestors'."""
        from persistence.conversation.messages import TranscriptRead, TranscriptView
        asked = TranscriptRead(view=TranscriptView.DISPLAY if compacted else TranscriptView.ACTIVE, limit=limit, offset=offset,
                               latest=True, include_lineage=ancestors)
        return [row.as_wire_row() for row in self._held.messages.read_transcript(session_id, asked)]

    def listed(self, sessions) -> list[dict]:
        """The row of each session named, as Hermes's list gives it; one the store does not hold is left out."""
        found = (self._held.sessions.summary(one, compact_rows=True) for one in dict.fromkeys(sessions))
        return [one.as_list_row() for one in found if one is not None]

    def _of_people(self) -> dict:
        """What the list people see leaves out, as Hermes's own route says it, archived sessions included."""
        from hermes_cli.web_routers.sessions import subagent_listing_scope
        include, exclude = subagent_listing_scope(self.home, source=None, sources=None, exclude_sources=None)
        return {"exclude_sources": exclude or None, "include_archived": True, "include_subagents": include}

    def newest_started(self, limit: int) -> list[dict]:
        """The sessions of the list people see, the last started first."""
        from hermes_cli.web_server_sessions import _session_rows
        return _session_rows(self._held, limit=limit, compact_rows=True, **self._of_people())

    def recent(self, limit: int) -> tuple[list[dict], int]:
        """The list people see as Hermes's own route gives it (GET /api/sessions, order=recent), the last used first, and how
        many sessions it has in all."""
        from hermes_cli.web_server_sessions import _session_count, _session_rows
        asked = self._of_people()
        rows = _session_rows(self._held, limit=limit, order_by_last_active=True, compact_rows=True, include_pinned=True, **asked)
        return rows, _session_count(self._held, **asked)

    def job_runs(self, job: str, limit: int, offset: int = 0) -> list[dict]:
        """A Routine's sessions, newest first."""
        from persistence.conversation.sessions import SessionWindow
        return [run.as_cron_row() for run in self._held.sessions.list_cron_job_runs(job, SessionWindow(limit=limit, offset=offset))]

    def search(self, words: str, *, roles, limit: int, offset: int = 0, sessions=None) -> list[dict]:
        """The messages these words are in, best first: of the whole profile, or of the sessions named alone."""
        fields = ("id", "session_id", "role", "snippet")
        found = self._held.search.search_messages(words, role_filter=roles, limit=limit, offset=offset, fields=fields, session_ids=sessions)
        return [{"id": int(hit.message_id), "session_id": str(hit.session_id), "role": hit.role, "snippet": hit.snippet} for hit in found]

    def message(self, session_id: str, row: int) -> dict | None:
        """One message by its row, of the session or its compression ancestors, whole, as a page shows it; None for one no page
        shows."""
        found = self._held.messages.read_display_message(session_id, row, include_lineage=True)
        return None if found is None else found.as_wire_row()

    def say_stopped(self, session_id: str, row: int) -> bool:
        """The mark Hermes puts on a Turn stopped in the middle of a reply, on this row; whether it is an active row of the
        session."""
        return bool(self._held.messages.merge_message_display_metadata(session_id, row, display_kind=None,
                                                                       display_metadata={"interrupted": True}))

    def refresh_prompts(self) -> int:
        """Every open session of the profile asked to build its system prompt again, on its next turn."""
        return self._held.sessions.request_prompt_refresh(None)

    def drop_empty(self, session_id: str) -> bool:
        """A session that never held a message, deleted."""
        from gateway.session_ingress_media import native_inputs_root
        return bool(self._held.sessions.delete_if_empty(session_id, media_root=str(native_inputs_root())))


def acquire(home=None) -> Store:
    """The store of the profile whose folder this is, or of the profile at work: the one this process shares, to write in."""
    from persistence_assembly import open_persistence, profile_scope
    return Store(open_persistence(profile_scope(home=None if home is None else pathlib.Path(home))))


def release(store: Store) -> None:
    store._held.close()


def read(profile: str, ask):
    """`ask(store)` of a profile's store, opened read-only as Hermes's own session routes open it; a profile or a store that
    is not there is refused as they refuse it."""
    from hermes_cli.web_routers.sessions import _with_db
    return _with_db(profile, lambda held: ask(Store(held)), read_only=True)
