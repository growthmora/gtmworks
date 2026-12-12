-- #2889: the time of the last use is on the update row, which no role of the app reads, and only a signed-in person moves it.
select json_build_object(
 'used_at_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='install_updates' and column_name='used_at'),
 'signed_in_only',has_function_privilege('authenticated','public.note_install_use()','execute')
  and not has_function_privilege('anon','public.note_install_use()','execute')
  and not has_function_privilege('service_role','public.note_install_use()','execute'),
 'no_role_reads_the_row',not has_table_privilege('authenticated','public.install_updates','select')
);
