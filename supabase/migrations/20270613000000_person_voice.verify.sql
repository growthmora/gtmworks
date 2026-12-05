-- #1481: a person's three voice overrides, null by default, and the one function that sets them, their own row only.
select json_build_object(
 'overrides_nullable_no_default', (select bool_and(is_nullable='YES' and column_default is null) = true and count(*) = 3 from information_schema.columns where table_schema='public' and table_name='people' and column_name in ('voice_longest_recording','voice_turn_end','voice_thinking_sound')),
 'people_rls', (select relrowsecurity from pg_class where oid='public.people'::regclass),
 'authenticated_can_set_voice', has_function_privilege('authenticated','public.set_voice_preferences(integer,numeric,text)','EXECUTE'),
 'anonymous_cannot_set_voice', not has_function_privilege('anon','public.set_voice_preferences(integer,numeric,text)','EXECUTE'),
 'voice_function_scoped', (select proconfig = array['search_path=""']::text[] and prosecdef from pg_proc where oid='public.set_voice_preferences(integer,numeric,text)'::regprocedure));
