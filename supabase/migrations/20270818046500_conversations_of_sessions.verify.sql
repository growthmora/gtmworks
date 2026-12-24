-- #4650: only the server asks which Conversations are on the sessions named, and the table stays closed to it.
select json_build_object(
 'the_server_asks',has_function_privilege('service_role','public.conversations_of_sessions(uuid,text[])','execute'),
 'nobody_else_asks',not has_function_privilege('authenticated','public.conversations_of_sessions(uuid,text[])','execute') and not has_function_privilege('anon','public.conversations_of_sessions(uuid,text[])','execute'),
 'the_table_stays_closed',not has_table_privilege('service_role','public.conversations','select')
);
