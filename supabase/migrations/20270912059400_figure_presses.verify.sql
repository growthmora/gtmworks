-- #5940: a press on a figure is written by an Administrator through its function alone, and read by those who are shown the figures.
select json_build_object(
 'table',to_regclass('public.figure_presses') is not null,
 'rls',(select relrowsecurity from pg_class where oid='public.figure_presses'::regclass),
 'no_direct_access',not has_table_privilege('authenticated','public.figure_presses','select')
  and not has_table_privilege('authenticated','public.figure_presses','insert')
  and not has_table_privilege('service_role','public.figure_presses','select')
  and not has_table_privilege('anon','public.figure_presses','select'),
 'press',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.press_figure(uuid,text)'::regprocedure)
  and has_function_privilege('authenticated','public.press_figure(uuid,text)','execute')
  and not has_function_privilege('anon','public.press_figure(uuid,text)','execute'),
 'pressed',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.figure_pressed(uuid,uuid[])'::regprocedure)
  and has_function_privilege('authenticated','public.figure_pressed(uuid,uuid[])','execute')
  and not has_function_privilege('anon','public.figure_pressed(uuid,uuid[])','execute'),
 'agents',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.figure_agents(uuid)'::regprocedure)
  and has_function_privilege('service_role','public.figure_agents(uuid)','execute')
  and not has_function_privilege('authenticated','public.figure_agents(uuid)','execute')
);
