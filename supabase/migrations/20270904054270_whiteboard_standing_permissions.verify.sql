-- #5427: only a person signed in gives, allows again or takes back a standing permission, through functions that run as their owner; nobody
-- reads or writes the tables by themselves, the Company key's service included; and the worker alone writes a lost Run's line.
select json_build_object(
 'a_person_alone_gives',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('service_role',f,'execute') and not has_function_privilege('anon',f,'execute')
   and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f))
  from unnest(array['public.give_whiteboard_permission(uuid,uuid,uuid,boolean,text,jsonb)','public.allow_routine_again(uuid,uuid,text,text)','public.take_back_permission(uuid,uuid)']::regprocedure[]) f),
 'the_tables_are_closed',(select bool_and(c.relrowsecurity and not has_table_privilege(r,c.oid,'select,insert,update,delete')) from pg_class c, unnest(array['anon','authenticated','service_role']) r
  where c.oid in ('public.standing_permissions'::regclass,'public.standing_permission_routines'::regclass,'public.standing_permission_runs'::regclass)),
 'the_agents_door_is_the_servers',has_function_privilege('service_role',d,'execute') and not has_function_privilege('authenticated',d,'execute'),
 'the_worker_alone_writes_lost_lines',has_function_privilege('service_role',l,'execute') and not has_function_privilege('authenticated',l,'execute'),
 'an_alert_may_be_one_persons',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_alerts' and column_name='person_id')
) from (select 'public.whiteboard_for_agent(jsonb,text,jsonb)'::regprocedure as d,'public.standing_permission_lines()'::regprocedure as l) made;
