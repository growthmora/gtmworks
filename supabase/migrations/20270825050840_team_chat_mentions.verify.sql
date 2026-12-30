-- #5084: a mention is one row of who, by whom and on which message, with no text of the chat; no signed-in caller reaches the table, a
-- Member reads and marks only their own through its functions, and only the server writes one or asks whose browsers are told.
select json_build_object(
 'table',to_regclass('public.team_chat_mentions') is not null,
 'textless',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='team_chat_mentions' and data_type in ('text','character varying','jsonb','json')),
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_mentions'::regclass)
  and not has_table_privilege('authenticated','public.team_chat_mentions','select,insert,update,delete') and not has_table_privilege('anon','public.team_chat_mentions','select'),
 'server_only',(select bool_and(has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.write_team_chat_mentions(uuid,uuid,bigint,timestamptz,uuid,uuid[],uuid[])','public.team_chat_mention_browsers(uuid,uuid,uuid,uuid)']) f),
 'by_a_member',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.team_chat_readers(uuid,uuid)','public.team_chat_mentions_of(uuid,uuid,bigint[])','public.my_team_chat_mentions(uuid)','public.mark_team_chat_mentions(uuid,boolean,uuid,bigint)','public.open_team_chat(uuid,uuid,timestamptz)']) f),
 'opening_reads_them',pg_get_functiondef('public.open_team_chat(uuid,uuid,timestamptz)'::regprocedure) like '%team_chat_mentions%',
 'fixed_paths',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where pronamespace='public'::regnamespace
  and proname in ('team_chat_readers','write_team_chat_mentions','team_chat_mentions_of','my_team_chat_mentions','mark_team_chat_mentions','team_chat_mention_browsers','open_team_chat'))
);
