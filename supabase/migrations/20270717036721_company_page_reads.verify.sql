-- #3672: a Company page's reads in one call run as the reader, so row-level security and every function it calls decide
-- each row as they did for the reads it folds; only a signed-in person may ask, and it writes nothing.
-- This file runs against the final schema.
select json_build_object(
 'signed_in_only',has_function_privilege('authenticated','public.company_page_reads(text)','execute')
  and not has_function_privilege('anon','public.company_page_reads(text)','execute')
  and not has_function_privilege('service_role','public.company_page_reads(text)','execute'),
 'runs_as_the_reader',(select not prosecdef from pg_proc where oid='public.company_page_reads(text)'::regprocedure),
 'writes_nothing',(select provolatile='s' from pg_proc where oid='public.company_page_reads(text)'::regprocedure)
);
