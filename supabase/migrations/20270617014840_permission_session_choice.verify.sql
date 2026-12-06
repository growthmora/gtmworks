-- #1484: a Contributor may send "For the rest of this Conversation" and not "Always allow"; it still runs as the owner.
select json_build_object(
 'session_for_writers',(select pg_get_functiondef(oid) like '%array[''once'',''session'',''always'',''deny'']%' and pg_get_functiondef(oid) like '%array[''once'',''session'',''deny'']%' from pg_proc where oid='public.permission_choices(uuid)'::regprocedure),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.permission_choices(uuid)'::regprocedure)
);
