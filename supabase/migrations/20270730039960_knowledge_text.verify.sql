-- #3996: the Company knowledge edit's old and new text are in the Company's log, readable only by Roles that may read the
-- knowledge, written only through the database function.
select json_build_object(
 'table',to_regclass('public.company_knowledge_edits') is not null
  and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_audit' and column_name in ('knowledge_old','knowledge_new')),
 'rls',(select relrowsecurity from pg_class where oid='public.company_knowledge_edits'::regclass),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='company_knowledge_edits' and policyname='company_knowledge_edits_read' and cmd='SELECT' and qual like '%is_member(company_id)%' and qual like '%can_read_knowledge(company_id)%'),
 'read_roles',(select bool_and(position(t in pg_get_functiondef('public.can_read_knowledge(uuid)'::regprocedure))>0) from unnest(array['owner','manager','contributor']) t)
  and not has_function_privilege('anon','public.can_read_knowledge(uuid)','execute') and not has_function_privilege('service_role','public.can_read_knowledge(uuid)','execute')
  and has_function_privilege('authenticated','public.can_read_knowledge(uuid)','execute'),
 'no_role_writes',not has_table_privilege('authenticated','public.company_knowledge_edits','insert') and not has_table_privilege('authenticated','public.company_knowledge_edits','update')
  and not has_table_privilege('authenticated','public.company_knowledge_edits','delete') and not has_table_privilege('anon','public.company_knowledge_edits','select'),
 'log_text',has_function_privilege('authenticated','public.log_company_knowledge(uuid,text,boolean,text,text)','execute')
  and not has_function_privilege('anon','public.log_company_knowledge(uuid,text,boolean,text,text)','execute')
  and not has_function_privilege('service_role','public.log_company_knowledge(uuid,text,boolean,text,text)','execute')
  and position('company_knowledge_edits' in pg_get_functiondef('public.log_company_knowledge(uuid,text,boolean,text,text)'::regprocedure))>0
  and position('can_manage_company(c)' in pg_get_functiondef('public.log_company_knowledge(uuid,text,boolean,text,text)'::regprocedure))>0
);
