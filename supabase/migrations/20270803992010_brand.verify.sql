-- #99201 (lab): the Brand's versions are reached through their functions alone; reading and saving are the signed-in
-- person's, the server's own read is the service role's.
select json_build_object(
 'table_private',(select relrowsecurity from pg_class where oid='public.brand_versions'::regclass)
  and not has_table_privilege('authenticated','public.brand_versions','select')
  and not has_table_privilege('anon','public.brand_versions','select'),
 'functions_definer',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.brand_read(uuid)'::regprocedure,'public.brand_history(uuid)'::regprocedure,'public.brand_save(uuid,jsonb,integer)'::regprocedure,'public.brand_of(uuid)'::regprocedure)),
 'members_reach',has_function_privilege('authenticated','public.brand_read(uuid)','execute')
  and has_function_privilege('authenticated','public.brand_history(uuid)','execute')
  and has_function_privilege('authenticated','public.brand_save(uuid,jsonb,integer)','execute')
  and not has_function_privilege('authenticated','public.brand_of(uuid)','execute'),
 'server_reads',has_function_privilege('service_role','public.brand_of(uuid)','execute'),
 'strangers_do_not',not has_function_privilege('anon','public.brand_read(uuid)','execute')
  and not has_function_privilege('anon','public.brand_history(uuid)','execute')
  and not has_function_privilege('anon','public.brand_save(uuid,jsonb,integer)','execute')
);
