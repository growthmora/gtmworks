-- #1719: the Plan board's files waiting to be written to storage are reached by the server and the Add-on's role alone,
-- the Add-on's role in the Company it acts for.
select json_build_object(
 'writes_reached_by_the_server_alone',has_table_privilege('service_role','public.plan_board_file_writes','delete')
  and not has_table_privilege('authenticated','public.plan_board_file_writes','select')
  and not has_table_privilege('anon','public.plan_board_file_writes','select')
  and not has_table_privilege('plan_board','public.plan_board_file_writes','update')
  and not has_column_privilege('plan_board','public.plan_board_file_writes','source','update')
  and not has_table_privilege('plan_board','public.plan_board_file_writes','delete'),
 'writes_kept_in_the_company',exists(select 1 from pg_policies where schemaname='public' and tablename='plan_board_file_writes'
  and roles='{plan_board}' and qual like '%plan_board.company%' and with_check like '%plan_board.company%'),
 'drops_wait_for_writes',pg_get_functiondef('public.plan_board_files_to_drop()'::regprocedure) like '%plan_board_file_writes%'
);
