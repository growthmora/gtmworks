-- #4439: the browsers people allowed are gtmworks's own rows, reached through its functions and by the Add-on for its own
-- Company alone; no alert open before this one waits to be sent.
select json_build_object(
 'no_role_reads_the_browsers',not has_table_privilege('authenticated','public.push_subscriptions','select') and not has_table_privilege('anon','public.push_subscriptions','select'),
 'row_level_security',(select relrowsecurity from pg_class where oid='public.push_subscriptions'::regclass),
 'the_add_on_reads_and_forgets',has_table_privilege('plan_board','public.push_subscriptions','select') and has_table_privilege('plan_board','public.push_subscriptions','delete')
  and not has_table_privilege('plan_board','public.push_subscriptions','insert') and not has_table_privilege('plan_board','public.push_subscriptions','update'),
 'only_the_gate_keeps_one',has_function_privilege('service_role','public.keep_push_subscription(uuid,uuid,text,text,text,boolean,text)','execute')
  and not has_function_privilege('authenticated','public.keep_push_subscription(uuid,uuid,text,text,text,boolean,text)','execute')
  and not has_function_privilege('authenticated','public.drop_push_subscription(uuid,uuid,text,bigint,text)','execute'),
 'only_the_worker_sends',has_function_privilege('service_role','public.company_alerts_to_send()','execute') and not has_function_privilege('authenticated','public.company_alerts_to_send()','execute')
  and not has_function_privilege('authenticated','public.company_alert_sent(uuid)','execute'),
 'a_deleted_account_forgets_its_browsers',pg_get_functiondef('public.delete_my_account()'::regprocedure) like '%push_subscriptions%'
);
