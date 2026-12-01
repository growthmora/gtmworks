-- #1094, the cutover: what archiving would stop is the Runs a Conversation's row holds, and the Member guard compares
-- the whole row, naming no switched-off Grant. Signatures, grants and the trigger stay; nothing is dropped.
select json_build_object(
 'stops_name_what_exists',position('agent_handovers' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))=0
  and position('open_runs' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))>0,
 'member_guard_names_no_grant',position('grant_' in pg_get_functiondef('public.guard_member()'::regprocedure))=0
  and position('to_jsonb(new)' in pg_get_functiondef('public.guard_member()'::regprocedure))>0
  and exists(select 1 from pg_trigger where tgrelid='public.members'::regclass and tgname='member_guard' and tgenabled='O'),
 'nothing_dropped',to_regclass('public.agent_handovers') is not null
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='members' and column_name='grant_publishing')
);
