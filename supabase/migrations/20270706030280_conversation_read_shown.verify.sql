-- #3028: a person's read mark takes the activity time they were shown too, and is written only by its signed-in person,
-- as the owner with search_path empty; the one before it is gone (the cutover).
select json_build_object(
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[])'::regprocedure)
  and has_function_privilege('authenticated','public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[])','execute')
  and not has_function_privilege('anon','public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[])','execute'),
 'one_read',(select count(*)=1 from pg_proc where proname='read_conversations' and pronamespace='public'::regnamespace)
);
