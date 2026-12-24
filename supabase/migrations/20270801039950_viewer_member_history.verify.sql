-- #3995: the Members change log and its Activity log rows are read by an active Owner, Manager or Contributor, never a
-- Viewer.
select json_build_object(
 'audit_read',exists(select 1 from pg_policies where schemaname='public' and tablename='member_audit' and policyname='audit_read' and cmd='SELECT'
  and qual like '%is_member(company_id)%' and qual like '%can_read_member_history(company_id)%' and qual like '%can_see_agent(company_id, agent_id)%'),
 'log_read',exists(select 1 from pg_policies where schemaname='public' and tablename='company_log' and policyname='company_log_read' and cmd='SELECT'
  and qual like '%source <> ''member_audit''%' and qual like '%company_id = ANY (( SELECT my_companies(ARRAY[''owner''::text, ''manager''::text, ''contributor''::text])%' and qual like '%agents_hidden_from_me%'),
 'history_roles',(select bool_and(position(t in pg_get_functiondef('public.can_read_member_history(uuid)'::regprocedure))>0) from unnest(array['owner','manager','contributor']) t)
  and position('viewer' in pg_get_functiondef('public.can_read_member_history(uuid)'::regprocedure))=0
  and has_function_privilege('authenticated','public.can_read_member_history(uuid)','execute')
  and not has_function_privilege('anon','public.can_read_member_history(uuid)','execute')
  and not has_function_privilege('service_role','public.can_read_member_history(uuid)','execute')
);
