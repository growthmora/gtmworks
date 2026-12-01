-- #1055 (spec #1054): a made profile is recorded as made without the per-Agent sub-agents choice, and the previous
-- release's writers, switch and tool-check functions stay (ADR 0023). Nothing is dropped.
select json_build_object(
 -- Since #1097 the record of a made Company profile writes no set-up flag.
 'records_a_made_company_profile',position('company_profiles' in pg_get_functiondef('public.record_company_profile_made(uuid,text)'::regprocedure))>0
  and position('tools_confirmed' in pg_get_functiondef('public.record_company_profile_made(uuid,text)'::regprocedure))=0
  and position('subagents' in pg_get_functiondef('public.record_company_profile_made(uuid,text)'::regprocedure))=0,
 'records_a_made_agent_profile',position('tools_confirmed' in pg_get_functiondef('public.record_agent_profile_made(uuid,text)'::regprocedure))>0
  and position('subagents' in pg_get_functiondef('public.record_agent_profile_made(uuid,text)'::regprocedure))=0,
 'worker_only',(select bool_and(has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.record_company_profile_made(uuid,text)','public.record_agent_profile_made(uuid,text)']) f),
 'old_contract_kept',to_regprocedure('public.record_company_profile(uuid,text,boolean)') is not null
  and to_regprocedure('public.record_agent_profile(uuid,text,boolean)') is not null
  and to_regprocedure('public.set_agent_subagents(uuid,boolean)') is not null
  and to_regprocedure('public.engine_tools_due()') is not null
  and to_regprocedure('public.begin_profile_tools(text)') is not null
  and to_regprocedure('public.record_profile_tools(text,boolean)') is not null,
 'the_stored_choices_stay',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_profiles' and column_name='subagents')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='agent_profiles' and column_name='subagents'),
 'nothing_dropped',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_profiles' and column_name='tools_confirmed')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_profiles' and column_name='tools_pending')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='agent_profiles' and column_name='tools_confirmed')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='agent_profiles' and column_name='tools_pending')
);
