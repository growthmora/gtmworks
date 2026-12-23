-- #4493: the row holds the two times, and the install owner's read stays theirs alone.
select json_build_object(
 'the_times_are_there',(select count(*)=2 from information_schema.columns where table_schema='public' and table_name='install_updates' and column_name in ('backup_failed_at','backup_good_at') and data_type='timestamp with time zone'),
 'the_app_reaches_no_row',not has_table_privilege('authenticated','public.install_updates','select') and not has_table_privilege('service_role','public.install_updates','select'),
 'a_signed_in_person_asks',has_function_privilege('authenticated','public.install_update()','execute') and not has_function_privilege('anon','public.install_update()','execute')
);
