-- #1367: the Add-ons' rows are reached by no role of the app but through their functions, which run as the owner with an
-- empty search path for signed-in people only; the Plan board's role reaches no table of gtmworks's but the
-- erasures asked of it, which it may mark erased and nothing more.
select json_build_object(
 'rows_closed',not has_table_privilege('authenticated','public.install_addons','select') and not has_table_privilege('service_role','public.install_addons','update')
  and not has_table_privilege('authenticated','public.company_addons','select') and not has_table_privilege('service_role','public.company_addons','update'),
 'signed_in_only',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute'))
  from unnest(array['public.addons_on(uuid)','public.company_addons(uuid)','public.install_addon(uuid,text)','public.update_addon(uuid,text)','public.remove_addon(uuid,text)','public.delete_addon_data(uuid,text,text)']::regprocedure[]) f),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.addons_on(uuid)'::regprocedure,'public.company_addons(uuid)'::regprocedure,'public.install_addon(uuid,text)'::regprocedure,
   'public.update_addon(uuid,text)'::regprocedure,'public.remove_addon(uuid,text)'::regprocedure,'public.delete_addon_data(uuid,text,text)'::regprocedure,'public.log_addon(uuid,text,text,jsonb)'::regprocedure)),
 'log_closed',not has_function_privilege('authenticated','public.log_addon(uuid,text,text,jsonb)','execute'),
 'plan_board_apart',not has_table_privilege('plan_board','public.members','select') and not has_table_privilege('plan_board','public.companies','select')
  and has_schema_privilege('plan_board','plan_board','create'),
 'erasures_for_the_addon',has_table_privilege('plan_board','public.addon_erasures','select') and not has_table_privilege('plan_board','public.addon_erasures','insert')
  and not has_table_privilege('plan_board','public.addon_erasures','delete') and not has_table_privilege('authenticated','public.addon_erasures','select')
  and not has_column_privilege('plan_board','public.addon_erasures','company_id','update')
);
