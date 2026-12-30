-- #2157 (the function took one more argument in #2138, which names the assistant): the log row of a Task made, its one-row guarantee and its Agent visibility.
select json_build_object(
 'source_accepted',(select position('kanban_cards' in pg_get_constraintdef(oid))>0 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check'),
 'earlier_source_kept',(select position('board_orchestration' in pg_get_constraintdef(oid))>0 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check'),
 'outside_assistant_kept',(select position('outside_assistant' in pg_get_constraintdef(oid))>0 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check'),
 'one_row',(select position('on conflict do nothing' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0)
  and to_regclass('public.company_log_kanban_task') is not null,
 'row_is_company',position('''company''' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0,
 'agent_named',position('agent_id' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0
  and position('hermes_agents' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0,
 'maker_checked',position('removed_at is null' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0
  and position('kanban_cards' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0
  and position('made_by=maker' in pg_get_functiondef('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure))>0,
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid='public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure),
 'server_only',has_function_privilege('service_role','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute'),
 'sequence',to_regclass('public.kanban_card_log_seq') is not null
);
