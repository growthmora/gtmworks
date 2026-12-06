-- #1628: the Add-on's role alone asks whether the Plan board is still on for a Company, a signed-in person alone asks
-- when it was turned on, and both answer off for a Company it is not on for.
select json_build_object(
 'on_asked_by_the_addon_alone',has_function_privilege('plan_board','public.plan_board_on(uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.plan_board_on(uuid,timestamptz)','execute')
  and not has_function_privilege('authenticated','public.plan_board_on(uuid,timestamptz)','execute')
  and not has_function_privilege('service_role','public.plan_board_on(uuid,timestamptz)','execute'),
 'turned_on_asked_by_a_person',has_function_privilege('authenticated','public.plan_board_turned_on(uuid)','execute')
  and not has_function_privilege('anon','public.plan_board_turned_on(uuid)','execute')
  and not has_function_privilege('plan_board','public.plan_board_turned_on(uuid)','execute'),
 'off_for_no_company',public.plan_board_on('00000000-0000-0000-0000-000000000000',null) is false
  and public.plan_board_turned_on('00000000-0000-0000-0000-000000000000') is null
);
