-- #1479: a person's pin and read time are on their own Conversation's row, holding no text, and the two functions that
-- write them are signed-in only and run as the owner with search_path empty.
select json_build_object(
 'columns',(select count(*)=2 from information_schema.columns where table_schema='public' and table_name='conversations'
  and column_name in ('pinned_at','read_at') and data_type='timestamp with time zone'),
 'guarded',(select relrowsecurity from pg_class where oid='public.conversations'::regclass)
  and not has_table_privilege('authenticated','public.conversations','update')
  and not has_table_privilege('anon','public.conversations','select'),
 'pin_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.pin_conversations(uuid,uuid[],boolean)'::regprocedure)
  and has_function_privilege('authenticated','public.pin_conversations(uuid,uuid[],boolean)','execute')
  and not has_function_privilege('anon','public.pin_conversations(uuid,uuid[],boolean)','execute'),
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.read_conversations(uuid,uuid[],boolean)'::regprocedure)
  and has_function_privilege('authenticated','public.read_conversations(uuid,uuid[],boolean)','execute')
  and not has_function_privilege('anon','public.read_conversations(uuid,uuid[],boolean)','execute')
);
