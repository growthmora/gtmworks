-- #3997: the Company's page reads carry the signed-in person's resolved waiting items, leaving removed sources out, and
-- keep their grants.
select json_build_object(
 'page_reads_done',position('''done''' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
  and position('i.person_id=auth.uid()' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
  and position('i.resolved_at is not null' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
  and position('i.agent_rule_id is null' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0,
 'page_reads_grants',has_function_privilege('authenticated','public.company_page_reads(text)','execute')
  and not has_function_privilege('anon','public.company_page_reads(text)','execute')
  and not has_function_privilege('service_role','public.company_page_reads(text)','execute')
  and (select not prosecdef from pg_proc where oid='public.company_page_reads(text)'::regprocedure)
);
