-- #1057 (spec #1054): a Company's shared space and profile are listed until made, and the previous release's work and
-- record functions stay (ADR 0023). Nothing is dropped.
select json_build_object(
 'lists_what_is_not_made',to_regprocedure('public.company_profile_make_work()') is not null
  and position('tools_' in pg_get_functiondef('public.company_profile_make_work()'::regprocedure))=0,
 'worker_only',has_function_privilege('service_role','public.company_profile_make_work()','execute')
  and not has_function_privilege('authenticated','public.company_profile_make_work()','execute')
  and not has_function_privilege('anon','public.company_profile_make_work()','execute'),
 'old_contract_kept',to_regprocedure('public.company_profile_work()') is not null
  and to_regprocedure('public.agent_profile_work()') is not null
  and to_regprocedure('public.shared_skills_work()') is not null
  and to_regprocedure('public.record_shared_skills(uuid,text)') is not null
  and to_regprocedure('public.forget_shared_space(uuid)') is not null
  and to_regprocedure('public.record_shared_space(uuid,text)') is not null,
 'nothing_dropped',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_profiles' and column_name='skills_shared')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='agent_profiles' and column_name='skills_shared')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_shared_spaces' and column_name='seen_at')
);
