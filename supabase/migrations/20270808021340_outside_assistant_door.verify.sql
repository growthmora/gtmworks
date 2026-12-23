-- #2134: the API asks the check before every request (within check_request since #3672), the key is one row no person's role reads, and only the server may
-- ask for it.
select json_build_object(
 'asked_before_every_request',exists(select 1 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole
  where r.rolname='authenticator' and 'pgrst.db_pre_request=public.check_request'=any(s.setconfig)),
 'one_key',(select count(*)=1 from public.outside_assistant_door),
 'table_closed',not has_table_privilege('anon','public.outside_assistant_door','select')
  and not has_table_privilege('authenticated','public.outside_assistant_door','select'),
 'key_server_only',has_function_privilege('service_role','public.outside_assistant_door_key()','execute')
  and not has_function_privilege('authenticated','public.outside_assistant_door_key()','execute')
  and not has_function_privilege('anon','public.outside_assistant_door_key()','execute')
);
