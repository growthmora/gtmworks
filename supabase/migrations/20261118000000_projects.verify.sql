-- The old board's tables and functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'projects_table_with_status',exists(select 1 from information_schema.columns where table_schema='public' and table_name='work_projects' and column_name='status'),
 'projects_rls',(select relrowsecurity from pg_class where oid='public.work_projects'::regclass),
 'signed_in_people_only',has_table_privilege('authenticated','public.work_projects','select') and not has_table_privilege('anon','public.work_projects','select'),
 'project_never_changes_company',not has_column_privilege('authenticated','public.work_projects','company_id','update')
);
