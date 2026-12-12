-- #2086: a person's erasure is recorded for the Add-ons, which read it and mark it as their own role alone.
select json_build_object(
 'table', to_regclass('public.addon_person_erasures') is not null,
 'row_level_security', (select relrowsecurity from pg_class where oid = 'public.addon_person_erasures'::regclass),
 'plan_board_reads', has_table_privilege('plan_board','public.addon_person_erasures','SELECT'),
 'plan_board_marks', has_column_privilege('plan_board','public.addon_person_erasures','erased_at','UPDATE'),
 'plan_board_names_no_one', not has_column_privilege('plan_board','public.addon_person_erasures','person_id','UPDATE'),
 'companies_kept', not has_column_privilege('plan_board','public.addon_person_erasures','companies','UPDATE'),
 'people_may_not', not has_table_privilege('authenticated','public.addon_person_erasures','SELECT'),
 'deletion_records', pg_get_functiondef('public.delete_my_account()'::regprocedure) like '%addon_person_erasures%',
 'deletion_ends_guest_standing', pg_get_functiondef('public.delete_my_account()'::regprocedure) like '%update public.company_guests set removed_at%');
