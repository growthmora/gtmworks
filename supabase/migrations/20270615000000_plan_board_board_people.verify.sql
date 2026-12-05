-- #1370: the Add-on's role reads people's emails through its view alone, nobody else reaches the view, and the gate's
-- question for a visitor answers the Company's id and nothing more.
select json_build_object(
 'people_read_only',has_table_privilege('plan_board','plan_board.people','select')
  and not has_table_privilege('plan_board','plan_board.people','insert'),
 'people_private',not has_table_privilege('anon','plan_board.people','select')
  and not has_table_privilege('authenticated','plan_board.people','select'),
 'emails_closed_to_the_role',not has_table_privilege('plan_board','auth.users','select'),
 'visited_asked_by_anyone',has_function_privilege('anon','public.plan_board_visited(text)','execute')
  and has_function_privilege('authenticated','public.plan_board_visited(text)','execute'),
 'visited_of_no_company',public.plan_board_visited('no-such-company') is null
);
