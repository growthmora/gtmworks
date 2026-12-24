"""The Engine's own session store of a profile (its ``state.db``), as this plugin reads and writes it: the one file here that
names the store's internals.

Since Hermes v1.0 the store sits behind an interface (``persistence_assembly``), and what was a method of ``SessionDB`` is a
function over the store's holder in ``persistence/sqlite/conversation/_store``. The plugin's reads need more than the
interface has (one walk of a Conversation that passes over a sub-agent's child, rows by their uid), so ``of`` answers a store
by the names the plugin's modules use, and by nothing else, over either release's. ``docs/engine-probes/session-read.md`` is
its check at each Engine pin bump."""
from __future__ import annotations

import contextlib
import importlib
import json
import pathlib

_STORE = "persistence.sqlite.conversation._store."
# What each name is in the pinned release: a function of this module, given the holder first.
_READS = {
    "get_session": "sessions", "get_messages": "messages", "_resume_lineage_ids": "messages", "get_session_by_title": "titles",
    "get_compression_tip": "compression", "search_messages": "search", "list_sessions_rich": "sessions",
    "list_cron_job_runs": "portability", "_get_session_rich_rows_batch": "portability",
    "patch_session_model_config": "sessions", "request_prompt_refresh": "prompt_refresh",
}


class _Store:
    """A v1 store handle by the names of ``SessionDB`` this plugin uses. A failure of SQLite's leaves as the interface's own
    error, which the Engine's routes answer as they answer theirs."""

    def __init__(self, handle):
        self._handle = handle
        self._held = handle._bound_store().holder()
        self.db_path = self._held.db_path

    def __getattr__(self, name):
        if name not in _READS:
            raise AttributeError(name)
        from persistence.sqlite._backend import translated
        asked = getattr(importlib.import_module(_STORE + _READS[name]), name)

        def call(*args, **kwargs):
            with translated():
                return asked(self._held, *args, **kwargs)
        return call

    @contextlib.contextmanager
    def _read_ctx(self):
        from persistence.sqlite._backend import translated
        with translated(), self._held._read_ctx() as conn:
            yield conn

    def _execute_write(self, change):
        from persistence.sqlite._backend import translated
        with translated():
            return self._held._execute_write(change)

    def _decode_content(self, content):
        return importlib.import_module(_STORE + "messages")._decode_content(content)

    def delete_session_if_empty(self, session_id: str) -> bool:
        from gateway.session_ingress_media import native_inputs_root
        return bool(self._handle.sessions.delete_if_empty(session_id, media_root=str(native_inputs_root())))

    def get_message_reactions(self, session_id: str, row: int) -> list:
        """The reactions kept on one message of the session, the empty list when it has none."""
        with self._read_ctx() as conn:
            found = conn.execute(
                f"SELECT display_metadata FROM messages WHERE id = ? AND session_id IN ({','.join('?' * len(lineage))})",
                (row, *lineage)).fetchone() if (lineage := self._resume_lineage_ids(session_id)) else None
        try:
            kept = json.loads(found[0]).get("reactions") if found and found[0] else None
        except (TypeError, ValueError, AttributeError):
            kept = None
        return [one for one in kept if isinstance(one, dict)] if isinstance(kept, list) else []


def of(store):
    """The store the Engine's own ``_with_db``, or an Agent at work, hands over, by the names above; a ``SessionDB`` of the
    release before has them itself."""
    return _Store(store) if hasattr(store, "_bound_store") else store


def acquire(path=None):
    """The store of a profile's ``state.db``, or of the profile the caller is in, as this process shares it with its gateway."""
    try:
        from persistence_assembly import open_persistence, profile_scope
    except ModuleNotFoundError:
        import hermes_state_registry
        return hermes_state_registry.acquire(path) if path is not None else hermes_state_registry.acquire()
    handle = open_persistence(profile_scope(home=pathlib.Path(path).parent) if path is not None else profile_scope(), eager=True)
    try:
        return _Store(handle)
    except BaseException:
        handle.close()
        raise


def release(db) -> None:
    if isinstance(db, _Store):
        db._handle.close()
        return
    import hermes_state_registry
    hermes_state_registry.release_or_close(db)
