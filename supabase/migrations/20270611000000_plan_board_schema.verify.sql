-- #1368: the Plan board Add-on's role reaches its own schema and the view of people, read only, and none of gtmworks's
-- own tables; nobody else reaches the view.
select json_build_object(
 'role_exists',exists(select 1 from pg_roles where rolname='plan_board' and not rolsuper and not rolcreaterole and not rolcreatedb),
 'schema_reachable',has_schema_privilege('plan_board','plan_board','usage') and has_schema_privilege('plan_board','plan_board','create'),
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
