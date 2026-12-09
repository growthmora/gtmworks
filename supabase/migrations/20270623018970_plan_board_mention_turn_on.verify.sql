-- #1897: a mention asked before the Plan board was last turned on keeps no grant and is refused by the worker; both
-- functions carry the turn-on the mention was asked under, and only the worker reads them.
select json_build_object(
 'work_and_grants_by_the_worker_alone',has_function_privilege('service_role','public.plan_board_mention_work(uuid)','execute')
  and has_function_privilege('service_role','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('plan_board','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('authenticated','public.plan_board_mention_granted(text)','execute')
  and not has_function_privilege('anon','public.plan_board_mention_work(uuid)','execute'),
 'asked_before_the_turn_on_is_refused',position('asked_at>=o.changed_at' in pg_get_functiondef('public.plan_board_mention_work(uuid)'::regprocedure))>0
  and position('asked_at>=o.changed_at' in pg_get_functiondef('public.plan_board_mention_granted(text)'::regprocedure))>0
);
