-- #99203 (lab): the Agents' functions are the service's alone, and none of them approves or publishes.
select json_build_object(
 'service_reaches',(select bool_and(has_function_privilege('service_role',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace and proname in ('agents_of_profile','agent_posts','agent_post_save','agent_post_act','agent_post_count','agent_post_notes')),
 'people_do_not',(select bool_and(not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace and proname in ('agents_of_profile','agent_posts','agent_post_save','agent_post_act','agent_post_count','agent_post_notes')),
 'never_approves',(select prosrc like '%act not in (''send'',''note'')%' from pg_proc where oid='public.agent_post_act(uuid,uuid,uuid,text,text)'::regprocedure)
);
