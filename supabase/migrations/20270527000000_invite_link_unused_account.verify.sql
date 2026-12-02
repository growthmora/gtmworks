-- #966: only the server asks whether an email's account is an unused shell and puts a taken-over one back.
select json_build_object(
 'server_only',(select bool_and(not has_function_privilege(r,f,'execute')) from unnest(array['anon','authenticated']) r,
   unnest(array['public.invite_link_unused_account(text)','public.invite_link_release_account(uuid)']) f),
 'server_calls',has_function_privilege('service_role','public.invite_link_unused_account(text)','execute')
   and has_function_privilege('service_role','public.invite_link_release_account(uuid)','execute')
);
