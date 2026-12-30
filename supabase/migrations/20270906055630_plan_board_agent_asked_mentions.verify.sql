-- #5563: a mention names a person or the Agent that asked, never both or neither; the worker alone reads what waits and
-- what a grant reaches, as before.
select json_build_object(
 'asked_by_one',exists(select 1 from pg_constraint where conname='plan_board_mentions_asked_by' and conrelid='public.plan_board_mentions'::regclass),
 'no_mention_changed',not exists(select 1 from public.plan_board_mentions where person_id is null and asked_by_agent is null),
 'work_and_grants_by_the_worker_alone',has_function_privilege('service_role','public.plan_board_mention_work(uuid)','execute')
  and has_function_privilege('service_role','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('plan_board','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('authenticated','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('anon','public.plan_board_mention_work(uuid)','execute')
);
