-- #1368: the Plan board Add-on's role reads the view of people and nothing more of it, nobody else reaches it, and the
-- role still reads none of gtmworks's own tables.
select json_build_object(
 'people_read_only',has_table_privilege('plan_board','plan_board.people','select')
  and not has_table_privilege('plan_board','plan_board.people','insert')
  and not has_table_privilege('plan_board','plan_board.people','update')
  and not has_table_privilege('plan_board','plan_board.people','delete'),
 'people_private',not has_table_privilege('anon','plan_board.people','select')
  and not has_table_privilege('authenticated','plan_board.people','select'),
 -- With no Company named, as here, the view shows nobody.
 'people_of_no_company_unseen',not exists(select 1 from plan_board.people),
 'gtmworks_tables_closed',not has_table_privilege('plan_board','public.people','select')
  and not has_table_privilege('plan_board','public.members','select')
  and not has_table_privilege('plan_board','public.companies','select')
);
