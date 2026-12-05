-- #1375: the Plan board's files are in a private bucket no role of the app's reaches, and the list of files to delete is
-- reached by the server and the Add-on's role alone.
select json_build_object(
 'bucket_private',exists(select 1 from storage.buckets where id='plan-board' and not public and file_size_limit=10485760),
 'no_policy_on_the_bucket',not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
  and (coalesce(qual,'') like '%plan-board%' or coalesce(with_check,'') like '%plan-board%')),
 'drops_taken_by_the_server_alone',has_function_privilege('service_role','public.plan_board_files_to_drop()','execute')
  and not has_function_privilege('authenticated','public.plan_board_files_to_drop()','execute')
  and not has_function_privilege('anon','public.plan_board_files_to_drop()','execute')
  and not has_function_privilege('plan_board','public.plan_board_files_to_drop()','execute'),
 'stored_confirmed_by_the_server_alone',has_function_privilege('service_role','public.plan_board_file_stored(uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.plan_board_file_stored(uuid,uuid)','execute')
  and not has_function_privilege('plan_board','public.plan_board_file_stored(uuid,uuid)','execute'),
 'drops_reached_by_the_server_alone',has_table_privilege('service_role','public.plan_board_file_drops','insert')
  and not has_table_privilege('authenticated','public.plan_board_file_drops','select')
  and not has_table_privilege('authenticated','public.plan_board_file_drops','insert')
  and not has_table_privilege('anon','public.plan_board_file_drops','insert')
  and not has_table_privilege('plan_board','public.plan_board_file_drops','update'),
 'drops_kept_in_the_company',exists(select 1 from pg_policies where schemaname='public' and tablename='plan_board_file_drops'
  and roles='{plan_board}' and qual like '%plan_board.company%' and with_check like '%plan_board.company%')
);
