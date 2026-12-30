-- #1371: a Guest's standing counts among the Companies a password link opens, and the function stays its callers' alone.
select json_build_object('guests_counted',position('company_guests' in pg_get_functiondef('public.password_link_allowed(uuid,uuid)'::regprocedure))>0,
 'closed',not has_function_privilege('authenticated','public.password_link_allowed(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.password_link_allowed(uuid,uuid)','execute'));
