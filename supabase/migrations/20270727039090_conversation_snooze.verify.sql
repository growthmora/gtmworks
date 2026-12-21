-- #3909: the Conversation's own snooze columns and function are present; the function is security definer with an empty
-- search_path, executable by authenticated and not anon, and the Company's page reads carry the snooze columns.
select json_build_object(
 'snoozed_columns',(select count(*)::int from information_schema.columns
  where table_schema='public' and table_name='conversations' and column_name in ('snoozed_until','snoozed_at'))=2,
 'snooze_function',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.snooze_conversations(uuid,uuid[],timestamp with time zone)'::regprocedure)
  and has_function_privilege('authenticated','public.snooze_conversations(uuid,uuid[],timestamp with time zone)','execute')
  and not has_function_privilege('anon','public.snooze_conversations(uuid,uuid[],timestamp with time zone)','execute'),
 'page_reads_snooze',position('''snoozed_until'',v.snoozed_until' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
  and position('''snoozed_at'',v.snoozed_at' in pg_get_functiondef('public.company_page_reads(text)'::regprocedure))>0
);
