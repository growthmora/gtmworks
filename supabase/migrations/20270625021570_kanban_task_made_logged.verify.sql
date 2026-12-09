-- #2157: the log row of a Task made, and its one-row guarantee.
select json_build_object(
 'source_accepted',(select position('kanban_cards' in pg_get_constraintdef(oid))>0 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check'),
 'row_is_company',position('''company''' in pg_get_functiondef('public.log_kanban_card_made(uuid,text,text,text)'::regprocedure))>0,
 'one_row',position('exists' in pg_get_functiondef('public.log_kanban_card_made(uuid,text,text,text)'::regprocedure))>0,
 'maker_checked',position('work_can_edit' in pg_get_functiondef('public.log_kanban_card_made(uuid,text,text,text)'::regprocedure))>0
  and position('auth.uid()' in pg_get_functiondef('public.log_kanban_card_made(uuid,text,text,text)'::regprocedure))>0,
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid='public.log_kanban_card_made(uuid,text,text,text)'::regprocedure),
 'signed_in_only',has_function_privilege('authenticated','public.log_kanban_card_made(uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_kanban_card_made(uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.log_kanban_card_made(uuid,text,text,text)','execute'),
 'sequence',to_regclass('public.kanban_card_log_seq') is not null
);
