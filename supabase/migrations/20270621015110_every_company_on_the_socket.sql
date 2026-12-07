-- #1511 (ADR 0046 item 7), the first step (ADR 0023): the seven tasks passed on the test Company (#1510), so every
-- Company's private Conversations run their Turns on the Engine's socket. The switch is turned on for every Company, and
-- a Company made from here on starts on it.
--
-- Only adds, for the previous release: it still reads the switch, and on it takes the socket's path for every Company;
-- its Run path's columns and functions stay until the cutover (20270621015111_conversation_runs_removed_cutover.sql),
-- which removes the switch with them. From here on no build turns a Company back: an older build cannot continue a
-- Conversation the socket made.
update public.companies set conversation_socket=true where not conversation_socket;
alter table public.companies alter column conversation_socket set default true;
