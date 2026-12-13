-- #3098: the update row carries the attempt, the stage with its count and how a failed update ended, which no role of the
-- app reads but through install_update, still the install owner's alone.
select json_build_object(
 'progress_columns',(select count(*) from information_schema.columns where table_schema='public' and table_name='install_updates'
  and column_name in ('attempt','stage','stage_done','stage_total','stage_unit','stage_at','recovery','reason'))=8,
 'owner_reads_only_through_function',has_function_privilege('authenticated','public.install_update()','execute')
  and not has_function_privilege('anon','public.install_update()','execute')
  and not has_table_privilege('authenticated','public.install_updates','select')
);
