-- #1028: when each Member last opened each team chat, with no text and no session of the chat; only the two functions
-- read and write it, as the signed-in Member.
select json_build_object(
 'table',to_regclass('public.team_chat_opens') is not null,
 'textless',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='team_chat_opens' and data_type in ('text','character varying','jsonb','json')),
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_opens'::regclass)
  and not has_table_privilege('authenticated','public.team_chat_opens','select')
  and not has_table_privilege('anon','public.team_chat_opens','select'),
 'open_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.open_team_chat(uuid,uuid,timestamptz)'::regprocedure)
  and has_function_privilege('authenticated','public.open_team_chat(uuid,uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.open_team_chat(uuid,uuid,timestamptz)','execute'),
 'names_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.team_chat_writer_names(uuid,uuid,text[])'::regprocedure)
  and has_function_privilege('authenticated','public.team_chat_writer_names(uuid,uuid,text[])','execute')
  and not has_function_privilege('anon','public.team_chat_writer_names(uuid,uuid,text[])','execute'),
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.team_chat_opened(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.team_chat_opened(uuid)','execute')
  and not has_function_privilege('anon','public.team_chat_opened(uuid)','execute')
);
