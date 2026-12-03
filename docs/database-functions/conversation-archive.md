# A Conversation's own archive mark (11)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/conversation-archive-off.test.mjs`.

**Columns (5):** `conversations.archived_at`, `conversations.archived_by`, `conversations.session_archived`, `conversations.session_mark_after`, `conversations.session_missing_since`

**Functions (6):**

- `archive_conversations`
- `conversation_session_marked`
- `conversation_session_missing`
- `conversation_sessions_later`
- `conversation_sessions_to_mark`
- `restore_conversations`
