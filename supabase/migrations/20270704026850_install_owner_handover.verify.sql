-- #2685: only the server's command (the service role) hands the install on or reads who owns it.
select json_build_object(
 'handover_server_only',has_function_privilege('service_role','public.set_install_owner(uuid)','execute')
  and not has_function_privilege('authenticated','public.set_install_owner(uuid)','execute')
  and not has_function_privilege('anon','public.set_install_owner(uuid)','execute'),
 'owner_read_server_only',has_function_privilege('service_role','public.install_owner_person()','execute')
  and not has_function_privilege('authenticated','public.install_owner_person()','execute')
  and not has_function_privilege('anon','public.install_owner_person()','execute'));
