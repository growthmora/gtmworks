-- #124: the profiles a Company's keys reach are read by the board's own rule for an Agent hidden from the reader.
select json_build_object('hidden_agent_left_out',(select count(*)=2 from regexp_matches(pg_get_functiondef('public.company_key_profiles(uuid)'::regprocedure),'can_see_agent\(c,','g')),
 'members_only',not has_function_privilege('anon','public.company_key_profiles(uuid)','execute'));
