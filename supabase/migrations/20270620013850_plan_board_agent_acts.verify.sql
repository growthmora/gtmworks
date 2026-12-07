-- #1385: the Add-on's role writes an act a person asks and withdraws it, never starts or ends one; the worker alone reads
-- what waits and what a grant reaches.
select json_build_object(
 'acts_written_by_the_addon',has_table_privilege('plan_board','public.plan_board_acts','insert')
  and not has_table_privilege('plan_board','public.plan_board_acts','update')
  and has_column_privilege('plan_board','public.plan_board_acts','withdrawn_at','update')
  and not has_column_privilege('plan_board','public.plan_board_acts','outcome','update')
  and has_table_privilege('service_role','public.plan_board_acts','update')
  and not has_table_privilege('authenticated','public.plan_board_acts','select')
  and not has_table_privilege('anon','public.plan_board_acts','select'),
 'work_and_grants_by_the_worker_alone',has_function_privilege('service_role','public.plan_board_act_work(uuid)','execute')
  and has_function_privilege('service_role','public.plan_board_act_granted(text)','execute')
  and not has_function_privilege('plan_board','public.plan_board_act_granted(text)','execute')
  and not has_function_privilege('authenticated','public.plan_board_act_granted(text)','execute')
  and not has_function_privilege('anon','public.plan_board_act_work(uuid)','execute'),
 'no_grant_answers_nothing',not exists(select 1 from public.plan_board_act_granted('not-a-grant'))
);
