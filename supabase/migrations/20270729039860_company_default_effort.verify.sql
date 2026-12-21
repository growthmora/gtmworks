-- #3986: the Company's default thinking level is Medium until the Owner chooses Low, Medium or High; the database function
-- alone changes it, as an active Administrator, and every signed-in caller can execute it.
select json_build_object(
 'default_medium',(select column_default like '%medium%' from information_schema.columns where table_schema='public' and table_name='companies' and column_name='default_effort'),
 'levels_checked',(select position('low' in pg_get_constraintdef(oid))>0 and position('medium' in pg_get_constraintdef(oid))>0
  and position('high' in pg_get_constraintdef(oid))>0 from pg_constraint where conname='companies_default_effort_check'),
 'signed_in_only',has_function_privilege('authenticated','public.set_company_default_effort(uuid,text)','execute')
  and not has_function_privilege('anon','public.set_company_default_effort(uuid,text)','execute')
  and not has_function_privilege('service_role','public.set_company_default_effort(uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.set_company_default_effort(uuid,text)'::regprocedure),
 'checks_owner',position('is_company_owner' in pg_get_functiondef('public.set_company_default_effort(uuid,text)'::regprocedure))>0,
 'checks_effort',position('companyEffortInvalid' in pg_get_functiondef('public.set_company_default_effort(uuid,text)'::regprocedure))>0
);
