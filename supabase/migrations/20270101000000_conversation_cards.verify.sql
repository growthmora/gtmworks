-- The old board's Cards, their Conversation trigger, visibility functions and policies this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'internals_uncallable',(select bool_and(not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute'))
  from unnest(array['public.chat_card_title(text,text)']) f),
 'run_close_unchanged',position('work_cards' in pg_get_functiondef('public.close_conversation_run(uuid,text,text,text,text,bigint,bigint)'::regprocedure))=0
);
