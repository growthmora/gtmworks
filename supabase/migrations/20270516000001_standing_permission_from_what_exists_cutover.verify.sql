-- #1094, the cutover: what archiving would stop is the Runs a Conversation's row holds, and the Member guard compares
-- the whole row, naming no switched-off Grant. Signatures, grants and the trigger stay; nothing is dropped.
-- What this checked of a Conversation's Run was removed by 20270621015111_conversation_runs_removed_cutover.sql (#1511),
-- whose own check proves it gone.
select json_build_object(
 'member_guard_names_no_grant',position('grant_' in pg_get_functiondef('public.guard_member()'::regprocedure))=0
  and position('to_jsonb(new)' in pg_get_functiondef('public.guard_member()'::regprocedure))>0
  and exists(select 1 from pg_trigger where tgrelid='public.members'::regclass and tgname='member_guard' and tgenabled='O'),
 'nothing_dropped',to_regclass('public.agent_handovers') is not null
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='members' and column_name='grant_publishing')
);
