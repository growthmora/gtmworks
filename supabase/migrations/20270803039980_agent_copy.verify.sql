-- #3998: the two Agent-copy log/import functions are security definer with an empty search path, signed-in callers
-- alone may execute them, both check the Administrator's Role, the import refuses an existing name and gives a Company
-- holding a Provider key the waiting Agent its key wait.
select json_build_object(
 'export_signed_in',has_function_privilege('authenticated','public.log_agent_export(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_agent_export(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.log_agent_export(uuid,uuid)','execute'),
 'export_run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_agent_export(uuid,uuid)'::regprocedure),
 'export_checks_owner',position('is_company_owner' in pg_get_functiondef('public.log_agent_export(uuid,uuid)'::regprocedure))>0
  and position('agentExportNotAllowed' in pg_get_functiondef('public.log_agent_export(uuid,uuid)'::regprocedure))>0,
 'import_signed_in',has_function_privilege('authenticated','public.import_hermes_agent(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.import_hermes_agent(uuid,uuid,text)','execute')
  and not has_function_privilege('service_role','public.import_hermes_agent(uuid,uuid,text)','execute'),
 'import_run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.import_hermes_agent(uuid,uuid,text)'::regprocedure),
 'import_checks',position('is_company_owner' in pg_get_functiondef('public.import_hermes_agent(uuid,uuid,text)'::regprocedure))>0
  and position('agentImportTaken' in pg_get_functiondef('public.import_hermes_agent(uuid,uuid,text)'::regprocedure))>0
  and position('agent_key_waits' in pg_get_functiondef('public.import_hermes_agent(uuid,uuid,text)'::regprocedure))>0
  and position('IMPORT_HERMES_AGENT' in pg_get_functiondef('public.import_hermes_agent(uuid,uuid,text)'::regprocedure))>0,
 'actions',public.log_agent_action('EXPORT_HERMES_AGENT')='agent_exported'
  and public.log_agent_action('IMPORT_HERMES_AGENT')='agent_imported'
);
