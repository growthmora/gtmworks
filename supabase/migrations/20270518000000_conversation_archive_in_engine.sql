-- #1098 (spec #1089, ADR 0036 item 3): archiving and restoring a Conversation is written in the Engine at the click.
-- The archive mark is the Engine session's own: the new app writes it through the Engine driver for each Conversation
-- chosen, tells the person each one the Engine did not take, and logs who archived or restored it
-- (log_conversations_archived, conversation_archives). It keeps no mark of its own and runs no worker loop to carry one.
-- The pinned Engine's answers were measured first: docs/engine-probes/session-archive.md.
--
-- This first step adds only a note, as ADR 0023 requires: the previous release keeps everything it calls with its
-- meaning until the cutover (20270518000001_conversation_archive_in_engine_cutover.sql). Its worker's "Conversation
-- archive marks" loop still lists, settles and defers marks (conversation_sessions_to_mark, conversation_session_marked,
-- conversation_session_missing, conversation_sessions_later); its archive still writes the row's own mark for a
-- Conversation whose session the Engine does not hold yet (archive_conversations, restore_conversations); and its log
-- still clears the row's mark once the Engine took it, so its loop never writes an older one back. The new app calls none
-- of the six functions, and reads none of the five columns.
--
-- Nothing is dropped and no row is changed. conversations.archived_at, archived_by, session_archived, session_mark_after
-- and session_missing_since stay, switched off, until their removal spec (ADR 0036 item 6).
comment on function public.log_conversations_archived(uuid,uuid[],boolean) is
 'Logs who archived or restored each of the person''s Conversations; the mark is the Engine session''s own (#1098). Clears the row''s old mark for the previous release until 20270518000001_conversation_archive_in_engine_cutover.sql.';
