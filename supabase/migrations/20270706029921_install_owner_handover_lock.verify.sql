-- #2992: the handover locks the recipient's active Administrator memberships, and only the server's command hands it on.
select json_build_object(
 'handover_locks_memberships',pg_get_functiondef('public.set_install_owner(uuid)'::regprocedure) ~ 'removed_at is null\s+for share',
 'handover_server_only',has_function_privilege('service_role','public.set_install_owner(uuid)','execute')
  and not has_function_privilege('authenticated','public.set_install_owner(uuid)','execute')
  and not has_function_privilege('anon','public.set_install_owner(uuid)','execute'));
