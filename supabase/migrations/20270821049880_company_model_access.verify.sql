-- #4988: only the server reads what a Company's Providers offer without a Member's session.
select json_build_object(
 'the_servers_alone',has_function_privilege('service_role','public.company_model_access(uuid)','execute')
  and not has_function_privilege('authenticated','public.company_model_access(uuid)','execute')
  and not has_function_privilege('anon','public.company_model_access(uuid)','execute')
);
