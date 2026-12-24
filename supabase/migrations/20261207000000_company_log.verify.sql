-- The Card comment and activity tables, their copying triggers and functions this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'log_rls',(select relrowsecurity from pg_class where oid='public.company_log'::regclass),
 'members_read_own_company',exists(select 1 from pg_policies where schemaname='public' and tablename='company_log' and policyname='company_log_read' and cmd='SELECT' and (qual like '%company_id = ANY (( SELECT my_companies() AS my_companies)::uuid[])%' or qual like '%is_member(company_id)%')),
 'append_only',exists(select 1 from pg_trigger where tgrelid='public.company_log'::regclass and tgname='company_log_append_only'),
 'no_role_writes',not has_table_privilege('authenticated','public.company_log','insert') and not has_table_privilege('authenticated','public.company_log','update')
  and not has_table_privilege('authenticated','public.company_log','delete') and not has_table_privilege('authenticated','public.company_log','truncate')
  and not has_table_privilege('service_role','public.company_log','delete') and not has_table_privilege('service_role','public.company_log','update')
  and not has_table_privilege('anon','public.company_log','select'),
 'copying_triggers',(select count(*) from pg_trigger where tgname='member_audit_company_log')=1,
 'functions_closed',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
  and p.proname in ('refuse_log_change','log_actor_kind','log_member_details','log_member_action','log_agent_action','log_member_change','log_agent_event')
  and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))),
 'member_changes_migrated',not exists(select 1 from public.member_audit m where not exists(select 1 from public.company_log l where l.source='member_audit' and l.source_id=m.id
  and l.company_id=m.company_id and l.person_id=m.person_id and l.actor_id is not distinct from m.actor_id and l.created_at=m.created_at)),
 -- The Agent audit table was dropped with #342 (20270213000000): its rows stay in the log under their source, and an
 -- Agent change is written there directly.
 'agent_changes_logged',to_regprocedure('public.log_agent_event(uuid,uuid,text,uuid,text,jsonb)') is not null
);
