-- #3672: a page's sign-in check asks the database whether the token's session is live; only a signed-in person may ask,
-- it reads the session, its end and the person's ban, and it writes nothing.
-- This file runs against the final schema.
select json_build_object(
 'signed_in_only',has_function_privilege('authenticated','public.session_is_live()','execute')
  and not has_function_privilege('anon','public.session_is_live()','execute')
  and not has_function_privilege('service_role','public.session_is_live()','execute'),
 'reads_session_end_and_ban',position('auth.sessions' in pg_get_functiondef('public.session_is_live()'::regprocedure))>0
  and position('not_after' in pg_get_functiondef('public.session_is_live()'::regprocedure))>0
  and position('banned_until' in pg_get_functiondef('public.session_is_live()'::regprocedure))>0,
 'writes_nothing',(select provolatile='s' and prosecdef from pg_proc where oid='public.session_is_live()'::regprocedure)
);
