-- #846: an Agent waits on the reader for no approval or note mention of the old board, and is stuck for no failure on
-- one of its Cards. Since #1092 the face reads no waiting list and no failure at all: what waits on the reader is the
-- one wait that names an Agent (its keys), and no table that is switched off is read to find a failure.
select json_build_object(
 -- #883 leaves out the old Conversation record's question, hand and permission too (20270430000001).
 'old_kinds_left_out',position('waiting_list' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0
  and position('work_cards' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0,
 'old_card_failures_left_out',position('work_cards' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0
  and position('work_comments' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0
  and position('note_runs' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0
);
