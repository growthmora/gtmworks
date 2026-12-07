-- #1396: the Add-on's role reads a person's language and its Company's address, read only, and nobody else does.
select json_build_object(
 'people_language',exists(select 1 from information_schema.columns where table_schema='plan_board' and table_name='people' and column_name='language'),
 'address_read_only',has_table_privilege('plan_board','plan_board.company_address','select')
  and not has_table_privilege('plan_board','plan_board.company_address','insert')
  and not has_table_privilege('plan_board','plan_board.company_address','update'),
 'address_private',not has_table_privilege('anon','plan_board.company_address','select')
  and not has_table_privilege('authenticated','plan_board.company_address','select'),
 'address_of_no_company_unseen',not exists(select 1 from plan_board.company_address)
);
