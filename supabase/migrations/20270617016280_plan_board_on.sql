-- #1628: whether the Plan board is still on for a Company, as it was when gtmworks's gate let a request through.
--
-- The gate lets a request through while the Add-on is on for the Company, but a request it let through just before an
-- Administrator turned it off can reach the Add-on's database after the Company's data was erased
-- (addons/plan-board/db.mjs, erase), and its write would stay there, to come back on a reinstall. So the gate tells the
-- Add-on which turn-on it let the request through under (when the Plan board was last turned on for the Company), and
-- the Add-on asks again, under the Company's lock that erase takes too, before it reads or writes for a person: on, and
-- turned on at that same time. A request let through before a turn-off is refused even when the Plan board was installed
-- again meanwhile, since that is another turn-on.

-- The gate's question, asked with the person's own client: when the Plan board was last turned on for the Company, while
-- it is on and installed and the person is an active Member of it; null otherwise.
create function public.plan_board_turned_on(c uuid) returns timestamptz language sql stable security definer set search_path='' as $$
 select a.changed_at from public.company_addons a join public.install_addons i on i.addon=a.addon and i.version is not null
  where a.company_id=c and a.addon='plan-board' and a.turned_on and public.is_member(c);
$$;
revoke all on function public.plan_board_turned_on(uuid) from public, anon, authenticated, service_role;
grant execute on function public.plan_board_turned_on(uuid) to authenticated;

-- The Add-on's question, asked by its own role: whether the Plan board is on and installed for the Company, and, when
-- the gate said which turn-on it let the request through under, still on under that one. A request the gate named none
-- for (a visitor's read, or a gate from before this) is asked about the Plan board being on alone. It says nothing
-- else, and no browser may ask it.
create function public.plan_board_on(c uuid, since timestamptz) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.company_addons a join public.install_addons i on i.addon=a.addon and i.version is not null
  where a.company_id=c and a.addon='plan-board' and a.turned_on and (since is null or a.changed_at=since));
$$;
revoke all on function public.plan_board_on(uuid,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.plan_board_on(uuid,timestamptz) to plan_board;
