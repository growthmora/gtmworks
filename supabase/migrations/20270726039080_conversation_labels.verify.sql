-- #3908: the label tables are about people only and reachable through the signed-in Member's own functions; each
-- function is security definer with an empty search_path, executable by authenticated and not anon; the marks follow
-- both their label and their Conversation when either is deleted; the sidebar view accepts Group by label and labels.
select json_build_object(
 'labels_table',exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='conversation_labels' and c.relkind='r'),
 'marks_table',exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='conversation_label_marks' and c.relkind='r'),
 'labels_private',(select relrowsecurity from pg_class where oid='public.conversation_labels'::regclass)
  and not has_table_privilege('authenticated','public.conversation_labels','select')
  and not has_table_privilege('anon','public.conversation_labels','select'),
 'marks_private',(select relrowsecurity from pg_class where oid='public.conversation_label_marks'::regclass)
  and not has_table_privilege('authenticated','public.conversation_label_marks','select')
  and not has_table_privilege('anon','public.conversation_label_marks','select'),
 'marks_cascade',(select count(*)::int from pg_constraint
  where conrelid='public.conversation_label_marks'::regclass and contype='f' and confdeltype='c')=2,
 'read_function',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.conversation_labels_read(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.conversation_labels_read(uuid)','execute')
  and not has_function_privilege('anon','public.conversation_labels_read(uuid)','execute'),
 'write_functions',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.make_conversation_label(uuid,text,text)'::regprocedure,'public.rename_conversation_label(uuid,uuid,text)'::regprocedure,
   'public.delete_conversation_label(uuid,uuid)'::regprocedure,'public.set_conversation_label(uuid,uuid,uuid,boolean)'::regprocedure))
  and has_function_privilege('authenticated','public.make_conversation_label(uuid,text,text)','execute')
  and has_function_privilege('authenticated','public.rename_conversation_label(uuid,uuid,text)','execute')
  and has_function_privilege('authenticated','public.delete_conversation_label(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.set_conversation_label(uuid,uuid,uuid,boolean)','execute')
  and not has_function_privilege('anon','public.make_conversation_label(uuid,text,text)','execute')
  and not has_function_privilege('anon','public.rename_conversation_label(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.delete_conversation_label(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.set_conversation_label(uuid,uuid,uuid,boolean)','execute'),
 'view_fits_labels',position('"labels"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
  and position('"label"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
  and position('"conversations":{"labels":null}' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
);
