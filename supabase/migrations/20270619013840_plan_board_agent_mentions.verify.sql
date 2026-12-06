-- #1384: the Add-on's role reads the Agents each Member may mention and writes a mention, never starts or ends one; the
-- worker alone reads what waits and what a grant reaches; the Run page alone reads the Run behind a comment.
select json_build_object(
 'agents_read_only',has_table_privilege('plan_board','plan_board.agents','select')
  and not has_table_privilege('plan_board','plan_board.agents','insert')
  and not has_table_privilege('authenticated','plan_board.agents','select')
  and has_table_privilege('plan_board','plan_board.agent_picks','select')
  and not has_table_privilege('plan_board','plan_board.agent_picks','insert'),
 'mentions_written_by_the_addon',has_table_privilege('plan_board','public.plan_board_mentions','insert')
  and not has_table_privilege('plan_board','public.plan_board_mentions','update')
  and has_column_privilege('plan_board','public.plan_board_mentions','withdrawn_at','update')
  and not has_column_privilege('plan_board','public.plan_board_mentions','outcome','update')
  and has_table_privilege('service_role','public.plan_board_mentions','update')
  and not has_table_privilege('authenticated','public.plan_board_mentions','select')
  and not has_table_privilege('anon','public.plan_board_mentions','select'),
 'work_and_grants_by_the_worker_alone',has_function_privilege('service_role','public.plan_board_mention_work(uuid)','execute')
  and has_function_privilege('service_role','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('plan_board','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('authenticated','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('anon','public.plan_board_mention_work(uuid)','execute'),
 'run_read_by_the_page_alone',has_function_privilege('service_role','public.plan_board_mention_read(uuid,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.plan_board_mention_read(uuid,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.plan_board_mention_read(uuid,uuid,uuid)','execute'),
 'no_grant_answers_nothing',not exists(select 1 from public.plan_board_mention_granted('not-a-grant'))
);
