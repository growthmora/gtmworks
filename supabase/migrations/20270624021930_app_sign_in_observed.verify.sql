-- #2193: a Turn's observed replace is one locked step with the check, the Apps screen's 4-argument start still works
-- and takes the same lock, and both are the Owner's alone and run as their owner with an empty search path.
select json_build_object(
 'observed_replace',position('observed_flow' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('observed_at' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('for update' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'refuses_without_a_row',position('return false' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'both_locked',position('pg_advisory_xact_lock' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('pg_advisory_xact_lock' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid)'::regprocedure))>0,
 'owner_and_own_agent',position('is_company_owner(c)' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('company_app_agents(c)' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('x.own' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute')
  and not has_function_privilege('anon','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute')
  and not has_function_privilege('service_role','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute'),
 'runs_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure),
 'old_start_kept',to_regprocedure('public.start_app_sign_in(uuid,text,text,uuid)') is not null
  and has_function_privilege('authenticated','public.start_app_sign_in(uuid,text,text,uuid)','execute')
);
