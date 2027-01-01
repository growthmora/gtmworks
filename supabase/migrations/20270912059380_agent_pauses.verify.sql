-- #5938: what stands paused is written by the server alone and read by a Member through one function.
select json_build_object(
 'guarded',(select relrowsecurity from pg_class where oid='public.agent_pauses'::regclass)
  and not has_table_privilege('authenticated','public.agent_pauses','select')
  and not has_table_privilege('anon','public.agent_pauses','select'),
 'kept_by_server',has_function_privilege('service_role','public.keep_agent_pauses(uuid,double precision,jsonb,jsonb)','execute')
  and not has_function_privilege('authenticated','public.keep_agent_pauses(uuid,double precision,jsonb,jsonb)','execute')
  and not has_function_privilege('anon','public.keep_agent_pauses(uuid,double precision,jsonb,jsonb)','execute'),
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.company_pauses(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.company_pauses(uuid)','execute')
  and not has_function_privilege('anon','public.company_pauses(uuid)','execute'),
 'rules_wait',has_function_privilege('service_role','public.plan_board_mention_work(uuid)','execute')
  and not has_function_privilege('authenticated','public.plan_board_mention_work(uuid)','execute')
  and position('agent_pauses' in pg_get_functiondef('public.plan_board_mention_work(uuid)'::regprocedure))>0,
 'with_the_page',position('company_pauses' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
);
