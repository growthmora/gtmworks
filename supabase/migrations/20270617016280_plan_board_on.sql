-- #1628: whether the Plan board is still on for a Company, as it was when gtmworks's gate let a request through.
--
-- The gate lets a request through while the Add-on is on for the Company, but a request it let through just before an
-- Administrator turned it off can reach the Add-on's database after the Company's data was erased
-- (addons/plan-board/db.mjs, erase), and its write would stay there, to come back on a reinstall. So the gate tells the
-- Add-on which turn-on it let the request through under (when the Plan board was last turned on for the Company), and
-- the Add-on asks again, under the Company's lock that erase takes too, before it reads or writes for a person: on, and
-- turned on at that same time. A request let through before a turn-off is refused even when the Plan board was installed
-- again meanwhile, since that is another turn-on. The request to delete the data takes the same lock (below).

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

-- Deleting the Company's data of a removed Add-on (20270613000000_addons.sql), as before, but its request now waits for
-- every Plan board write under way for the Company and is dated once they are done. A write the Add-on let through holds
-- the Company's lock shared (addons/plan-board/db.mjs, the same key); this takes it alone, so a write that saw the Plan
-- board on, even one that began after the turn-off in the same transaction as this request, is dated before the request
-- and erased with the rest, and one that comes after finds it off.
create or replace function public.delete_addon_data(c uuid, a text, typed text) returns boolean language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'addonNotAllowed' using errcode='42501'; end if;
 if a is null or a not in ('plan-board') then raise exception 'addonUnknown' using errcode='22023'; end if;
 if btrim(coalesce(typed,'')) is distinct from (select btrim(name) from public.companies where id=c) then raise exception 'addonDataNotConfirmed' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('plan_board company '||c::text,0));
 -- Dated once the lock is held, not when the transaction began: every write under way is done by then. Then asked
 -- whether the Add-on is off, on a snapshot taken after that date: a reinstall while the request waited for the lock is
 -- seen and refuses it, and one committed later came after the cutoff, so nothing written under it is erased.
 cutoff:=clock_timestamp();
 if exists(select 1 from public.company_addons where company_id=c and addon=a and turned_on) then raise exception 'addonStillOn' using errcode='55000'; end if;
 -- One waiting request per Company and Add-on, in one statement: confirmed again while it waits, it covers what the
 -- Company has now, and its cutoff never moves back. Each confirmation is its own act in the Activity log.
 insert into public.addon_erasures(company_id,addon,requested_by,requested_at) values(c,a,auth.uid(),cutoff)
  on conflict (addon, company_id) where erased_at is null
  do update set requested_at=greatest(public.addon_erasures.requested_at, excluded.requested_at), requested_by=excluded.requested_by;
 perform public.log_addon(c,a,'addon_data_deleted',jsonb_build_object('private','owners'));
 return true;
end $$;
