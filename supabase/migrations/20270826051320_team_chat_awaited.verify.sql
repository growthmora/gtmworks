-- #5132: whom a Team chat's message is still to be told to is the server's alone, and holds ids and times, no text of the chat.
select json_build_object(
 'table',to_regclass('public.team_chat_awaited') is not null,
 'textless',(select array_agg(column_name::text order by column_name::text) from information_schema.columns where table_schema='public' and table_name='team_chat_awaited' and data_type in ('text','character varying','jsonb','json'))=array['delivery_id','run_id'],
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_awaited'::regclass)
  and not has_table_privilege('authenticated','public.team_chat_awaited','select,insert,update,delete') and not has_table_privilege('anon','public.team_chat_awaited','select,insert,update,delete'),
 'server',has_table_privilege('service_role','public.team_chat_awaited','select') and has_table_privilege('service_role','public.team_chat_awaited','insert')
  and has_table_privilege('service_role','public.team_chat_awaited','update') and has_table_privilege('service_role','public.team_chat_awaited','delete')
);
