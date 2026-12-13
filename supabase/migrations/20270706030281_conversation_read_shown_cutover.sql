-- #3028: the read mark that did not know the activity time its person was shown goes (was #2947).
--
-- A cutover (ADR 0023): the release an update replaces marks a Conversation read with read_conversations(uuid,uuid[],
-- boolean,timestamptz) while it serves, so it goes only once this release's app answers. This release marks it with the
-- overload 20270706030280_conversation_read_shown.sql added, which also takes the activity time each was shown with.
drop function public.read_conversations(uuid,uuid[],boolean,timestamptz);
