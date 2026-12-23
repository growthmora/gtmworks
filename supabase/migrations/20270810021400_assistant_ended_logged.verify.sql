-- #2140: ending a Member's Outside assistant writes its line, and stays an Administrator's own act.
select json_build_object(
 'logged',position('assistant_ended' in pg_get_functiondef('public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)','execute')
);
