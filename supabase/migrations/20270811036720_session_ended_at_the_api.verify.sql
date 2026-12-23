-- #3672: the API asks both checks before every request.
select json_build_object(
 'asked_before_every_request',exists(select 1 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole
  where r.rolname='authenticator' and 'pgrst.db_pre_request=public.check_request'=any(s.setconfig)),
 'asks_of_the_assistant_too',position('check_outside_assistant()' in pg_get_functiondef('public.check_request()'::regprocedure))>0,
 'the_api_may_ask',has_function_privilege('anon','public.check_request()','execute') and has_function_privilege('authenticated','public.check_request()','execute')
  and has_function_privilege('service_role','public.check_request()','execute')
);
