-- The old board's tables and functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'request_keys_do_not_need_a_membership',not exists(select 1 from pg_constraint where conrelid='public.agent_requests'::regclass and contype='f' and confrelid='public.members'::regclass) and exists(select 1 from pg_policies where schemaname='public' and tablename='agent_requests' and policyname='agent_requests_insert' and with_check like '%is_member%'),
 -- A request goes to one of the Company's own Agents since spec #695; the role agents' list went with them.
 'role_agent_list_removed_by_20270418000001',to_regprocedure('public.company_agents(uuid)') is null
);
