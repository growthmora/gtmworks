// A session file from another app (#1498), as the Engine's importer takes it; no import here, so next.config.mjs reads it.
// The largest log the Engine's importer reads (hermes_cli/foreign_sessions_browser.py MAX_LOG_BYTES, the pinned
// v0.23.0): a bigger one it refuses, so the route refuses it before its bytes are read.
export const foreignLogLimit=32*1024*1024;
// Room for the import form's other fields: the Company, the Conversation's new id, the Agent, the app.
export const foreignFormRoom=64*1024;
// The apps a session comes from, in the importer's own names (hermes_cli/foreign_sessions.py _SOURCE_LABELS).
export const foreignSources=/** @type {const} */(['claude','codex']);
// The `source` the Engine labels an imported session with, its apps' own names in its store
// (hermes_cli/foreign_sessions.py _SOURCE_DB_NAMES, written by hermes_state_portability.py import_foreign_history): a
// Conversation's own session is the socket's (`tui`/`cli`), never one of these (#2009).
export const importedSources=/** @type {const} */(['claude-code','codex-cli']);
