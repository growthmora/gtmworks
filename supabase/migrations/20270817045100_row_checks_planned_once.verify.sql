-- #4510: the four row checks keep their plans, and keep the owner, the rights and the callers they had.
select json_build_object(
 'each_keeps_its_plans',(select count(*)=4 from pg_proc p join pg_language l on l.oid=p.prolang where l.lanname='plpgsql' and p.oid in ('public.is_member(uuid)'::regprocedure,'public.is_company_owner(uuid)'::regprocedure,'public.can_see_agent(uuid,uuid)'::regprocedure,'public.agent_visible_to(uuid,uuid,uuid)'::regprocedure)),
 'each_runs_as_before',(select count(*)=4 from pg_proc p where p.prosecdef and p.provolatile='s' and p.proconfig=array['search_path=""'] and p.oid in ('public.is_member(uuid)'::regprocedure,'public.is_company_owner(uuid)'::regprocedure,'public.can_see_agent(uuid,uuid)'::regprocedure,'public.agent_visible_to(uuid,uuid,uuid)'::regprocedure)),
 'a_signed_in_person_asks_three',has_function_privilege('authenticated','public.is_member(uuid)','execute') and has_function_privilege('authenticated','public.is_company_owner(uuid)','execute') and has_function_privilege('authenticated','public.can_see_agent(uuid,uuid)','execute'),
 'nobody_asks_for_another_person',not has_function_privilege('authenticated','public.agent_visible_to(uuid,uuid,uuid)','execute') and not has_function_privilege('anon','public.agent_visible_to(uuid,uuid,uuid)','execute'),
 'nobody_signed_out_asks',not has_function_privilege('anon','public.is_member(uuid)','execute') and not has_function_privilege('anon','public.is_company_owner(uuid)','execute') and not has_function_privilege('anon','public.can_see_agent(uuid,uuid)','execute')
);
