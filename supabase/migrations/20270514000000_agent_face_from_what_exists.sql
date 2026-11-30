-- #1092 (spec #1089): an Agent's face and an Agent's work are worked out only from what exists today. This first step
-- changes nothing: the reads change in the cutover (20270514000001_agent_face_from_what_exists_cutover.sql), because
-- 20270430000001_conversation_record_off_cutover.sql writes both functions and belongs to the same cutover stage, after
-- this release's first step. The previous release keeps the face it was built for until then, as ADR 0023 requires, and
-- the new app reads the same states from it.
--
-- Nothing is dropped and no row is changed. The reads that stop reading Channels, the old board, the requests, Handovers,
-- notes, the rule record and the copies of Routine runs are in the cutover.
comment on function public.agent_work(uuid) is
 'An Agent''s work and failure for the reader: its reads change in 20270514000001_agent_face_from_what_exists_cutover.sql (#1092).';
comment on function public.agent_face_states(uuid) is
 'An Agent''s one state for the reader: its reads change in 20270514000001_agent_face_from_what_exists_cutover.sql (#1092).';
