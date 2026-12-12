-- #2086: erasing one person deletes their own rows of each Add-on. It follows core's account deletion (#2583,
-- public.delete_my_account()), which ends the person's memberships, lets their username and bio go, closes their sign-in
-- and keeps everything they wrote. gtmworks never runs an Add-on's code (ADR 0045): as a Company's erasure is recorded in
-- public.addon_erasures, the person is recorded here for every Add-on on the install, and the Add-on, as its own role,
-- deletes the rows that are theirs alone in every Company (their settings, saved searches, Company views, focus time,
-- browsers, Drawer and the like) and marks the request erased. Their cards, comments and everything else they wrote on
-- shared boards stay. An Administrator removing a member erases nothing: a member added back finds their own rows again.
create table public.addon_person_erasures (
 id bigint generated always as identity primary key,
 person_id uuid not null references public.people(id) on delete cascade,
 addon text not null check (addon in ('plan-board')),
 -- Every Company the person was ever a Member or Guest of, read as they deleted their account: where their own rows may
 -- be, a Company with no board of the Add-on's yet included.
 companies uuid[] not null default '{}',
 requested_at timestamptz not null default now(),
 erased_at timestamptz
);
-- One waiting request per person and Add-on.
create unique index addon_person_erasures_waiting on public.addon_person_erasures(addon, person_id) where erased_at is null;
alter table public.addon_person_erasures enable row level security;
revoke all on public.addon_person_erasures from public, anon, authenticated, service_role;
grant select, update (erased_at) on public.addon_person_erasures to plan_board;
create policy addon_person_erasures_plan_board on public.addon_person_erasures for all to plan_board using (addon='plan-board') with check (addon='plan-board');
comment on table public.addon_person_erasures is 'A person who deleted their account, whose own rows of an Add-on the Add-on erases as its own role (#2086, ADR 0045).';

-- The account deletion of #2583, recording the person for each Add-on on the install, in the same transaction: a deletion
-- refused (the last Administrator of a Company, the install's owner) records nothing.
create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 update public.members set removed_at = now() where person_id = me and removed_at is null;
 -- Their Guest standing ends too (#2086): erased, they are nobody's to notify or email; the rows stay, naming the Companies.
 update public.company_guests set removed_at = now() where person_id = me and removed_at is null;
 -- After the removal, so a last Administrator is told so first; either refusal rolls the whole transaction back.
 if exists(select 1 from public.install_owner where person_id = me) then raise exception 'install owner cannot be removed' using errcode = 'P0001'; end if;
 update public.people set username = null, bio = null where id = me;
 -- The auth server reads banned_until into a time of its own, so the ban is a date far ahead, not 'infinity'.
 update auth.users set banned_until = '2999-12-31 00:00:00+00' where id = me;
 -- Each Add-on the install has had erases the person's own rows (#2086).
 insert into public.addon_person_erasures(person_id, addon, companies)
  select me, a.addon, array(select company_id from public.members where person_id = me
   union select company_id from public.company_guests where person_id = me order by 1)
  from public.install_addons a
  on conflict (addon, person_id) where erased_at is null do nothing;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
