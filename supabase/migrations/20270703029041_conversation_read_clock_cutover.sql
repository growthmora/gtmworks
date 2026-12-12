-- #2904: the read mark that knew only the database's clock goes.
--
-- A cutover (ADR 0023): the release an update replaces marks a Conversation read with read_conversations(uuid,uuid[],
-- boolean) while it serves, so it goes only once this release's app answers. This release marks it with the overload
-- 20270703029040_conversation_read_clock.sql added, which also takes the reading server's own time.
drop function public.read_conversations(uuid,uuid[],boolean);
