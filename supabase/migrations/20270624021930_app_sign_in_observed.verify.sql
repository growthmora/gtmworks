-- #2193: a Turn's observed replace is one locked step with the check, the Apps screen's 4-argument start and the previous
-- release's 3-argument one still work and take the same lock, and every start is the Owner's alone and runs as their
-- owner with an empty search path.
select json_build_object(
 'observed_replace',position('observed_flow' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('observed_at' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('for update' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'visible_observation',position('is_company_owner(s.company_id)' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'refuses_without_a_row',position('return false' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'all_locked',(select bool_and(position('pg_advisory_xact_lock' in pg_get_functiondef(f))>0)
  from unnest(array['public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','public.start_app_sign_in(uuid,text,text,uuid)','public.start_app_sign_in(uuid,text,text)']::regprocedure[]) f),
 'owner_and_own_agent',position('is_company_owner(c)' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('company_app_agents(c)' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0
  and position('x.own' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute')
  and not has_function_privilege('anon','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute')
  and not has_function_privilege('service_role','public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.start_app_sign_in(uuid,text,text,uuid,text,timestamptz)'::regprocedure,'public.start_app_sign_in(uuid,text,text,uuid)'::regprocedure,'public.start_app_sign_in(uuid,text,text)'::regprocedure)),
 'old_starts_kept',to_regprocedure('public.start_app_sign_in(uuid,text,text,uuid)') is not null
  and has_function_privilege('authenticated','public.start_app_sign_in(uuid,text,text,uuid)','execute')
  and to_regprocedure('public.start_app_sign_in(uuid,text,text)') is not null
  and has_function_privilege('authenticated','public.start_app_sign_in(uuid,text,text)','execute'),
 'old_check_kept',position('^[a-z][a-z0-9-]{0,63}$' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text)'::regprocedure))>0
  and position('^[a-z][a-z0-9_-]{0,63}$' in pg_get_functiondef('public.start_app_sign_in(uuid,text,text)'::regprocedure))=0
);
