-- #4495: the row holds why the pages wait, and the install owner's read stays theirs alone.
select json_build_object(
 'the_reason_is_there',(select count(*)=1 from information_schema.columns where table_schema='public' and table_name='install_updates' and column_name='pages_waiting' and data_type='text' and is_nullable='YES'),
 'the_app_reaches_no_row',not has_table_privilege('authenticated','public.install_updates','select') and not has_table_privilege('service_role','public.install_updates','select'),
 'a_signed_in_person_asks',has_function_privilege('authenticated','public.install_update()','execute') and not has_function_privilege('anon','public.install_update()','execute')
);
