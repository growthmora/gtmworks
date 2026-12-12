-- #2911: a reader reads who answered a Team chat's prompts since a moment through a function that names the Member, only for an
-- Agent they may see; a signed-out caller cannot call it.
select json_build_object(
 'names_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.team_chat_answers_since(uuid,uuid,timestamptz)'::regprocedure)
  and has_function_privilege('authenticated','public.team_chat_answers_since(uuid,uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.team_chat_answers_since(uuid,uuid,timestamptz)','execute')
);
