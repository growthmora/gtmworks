-- #4438: the alerts have their place, one open row per fault, and only the functions reach it.
select json_build_object(
 'one_open_per_fault',exists(select 1 from pg_indexes where schemaname='public' and indexname='company_alerts_open' and indexdef like 'CREATE UNIQUE INDEX%'),
 'no_role_reads_the_tables',not has_table_privilege('authenticated','public.company_alerts','select') and not has_table_privilege('anon','public.company_alerts','select')
  and not has_table_privilege('authenticated','public.company_alert_reads','select'),
 'only_the_worker_raises',has_function_privilege('service_role','public.keep_company_alerts(uuid,text,jsonb,text[])','execute') and not has_function_privilege('authenticated','public.keep_company_alerts(uuid,text,jsonb,text[])','execute'),
 'a_signed_in_person_asks',has_function_privilege('authenticated','public.administrator_alerts(uuid)','execute') and not has_function_privilege('anon','public.administrator_alerts(uuid)','execute')
);
