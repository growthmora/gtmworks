-- #954: the page's check asks what the claim asks, and stays the server's alone.
select json_build_object('asks_as_the_claim',position('password_link_allowed' in pg_get_functiondef('public.password_link_open(text)'::regprocedure))>0
  and position('install_owner' in pg_get_functiondef('public.password_link_open(text)'::regprocedure))>0,
 'server_only',has_function_privilege('service_role','public.password_link_open(text)','execute')
  and not has_function_privilege('authenticated','public.password_link_open(text)','execute')
  and not has_function_privilege('anon','public.password_link_open(text)','execute'));
