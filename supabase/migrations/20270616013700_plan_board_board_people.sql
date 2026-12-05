-- #1370 (spec #1365 stories 14-16, ADR 0045): who is on a Plan board and who may see it.
--
-- A board Admin invites a person of the Company by their name or their email (addons/plan-board/db.mjs). The view of
-- people the Add-on reads (20270614000000_plan_board_people.sql) gains each one's sign-in email, so an email typed in
-- the Share dialog finds its person; the Add-on matches it whole and never lists anyone's email back. Still only the
-- Company the Add-on's transaction names is seen, Active Members only.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role, lower(u.email) as email
 from public.members m join public.people p on p.id=m.person_id left join auth.users u on u.id=p.id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid;
revoke all on plan_board.people from public;
grant select on plan_board.people to plan_board;

-- A public board is read by anyone with its address, signed in or not, read only. gtmworks's gate asks this, with the
-- server's own role, for a request it would otherwise answer with the missing page: the Company the address names, when
-- the Plan board Add-on is on for it and installed, or null. It says nothing else; whether the board itself is public is
-- the Add-on's to say, and it serves such a visitor that board's page and its read alone (lib/plan-board-gate.mjs). No
-- browser may ask it: a Company's id, and whether the Add-on is on for it, are not told to whoever knows its address.
create function public.plan_board_visited(s text) returns uuid language sql stable security definer set search_path='' as $$
 select c.id from public.companies c join public.company_addons a on a.company_id=c.id and a.addon='plan-board' and a.turned_on
  join public.install_addons i on i.addon=a.addon and i.version is not null
 where c.slug=s;
$$;
revoke all on function public.plan_board_visited(text) from public;
grant execute on function public.plan_board_visited(text) to service_role;
