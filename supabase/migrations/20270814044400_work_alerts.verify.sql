-- #4440: the three kinds are taken, and only an Administrator's own call marks a request handled.
select json_build_object(
 'three_kinds_more',exists(select 1 from pg_constraint where conname='company_alerts_kind_check' and pg_get_constraintdef(oid) like '%request%'),
 'the_worker_is_told_of_ended_ones',pg_get_function_result('public.company_alerts_work()'::regprocedure) like '%accounts_told jsonb%',
 'only_the_worker_reads_it',has_function_privilege('service_role','public.company_alerts_work()','execute') and not has_function_privilege('authenticated','public.company_alerts_work()','execute'),
 'a_signed_in_person_handles',has_function_privilege('authenticated','public.handle_administrator_alert(uuid,uuid)','execute') and not has_function_privilege('anon','public.handle_administrator_alert(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.handle_administrator_alert(uuid,uuid)','execute')
);
