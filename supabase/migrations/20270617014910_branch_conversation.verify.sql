-- #1491: a signed-in person asks it, nobody signed out does, and it runs as the owner.
select json_build_object(
 'person_asks',has_function_privilege('authenticated','public.branch_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.branch_conversation(uuid,uuid,uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.branch_conversation(uuid,uuid,uuid,text)'::regprocedure)
);
