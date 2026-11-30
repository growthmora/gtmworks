-- #1058, the first step: the Agent on a Company's own profile is named once, and the old `default` profile's move is no
-- work any more. Nothing is dropped.
select json_build_object(
 'agent_named',to_regprocedure('public.company_profile_agent(uuid)') is not null,
 'make_work_does_not_move',position('w.move' in pg_get_functiondef('public.company_profile_make_work()'::regprocedure))=0
  and position('w.attach,false from' in pg_get_functiondef('public.company_profile_make_work()'::regprocedure))>0,
 'keeper_kept',to_regclass('public.company_profile_keepers') is not null,
 'columns_kept',(select count(*)=2 from pg_attribute where attrelid='public.hermes_agents'::regclass and attname in ('instructions','apps') and not attisdropped)
);
