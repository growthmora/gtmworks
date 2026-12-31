-- #5691: the two reasons of a Routine's alert are taken.
select json_build_object(
 'a_result_not_sent',exists(select 1 from pg_constraint where conname='company_alerts_reason_check' and pg_get_constraintdef(oid) like '%unsent%'),
 'paused_by_the_engine',exists(select 1 from pg_constraint where conname='company_alerts_reason_check' and pg_get_constraintdef(oid) like '%stopped%')
);
