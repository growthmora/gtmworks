-- #2583 (part of #2457, parent #2362): a person deletes their own account (Omar, 2026-12-11). It is a Member's removal, run
-- for every Company the person belongs to and in one transaction: each active membership gets its removed_at (what
-- remove_member writes), so the guard on members refuses the last Administrator of a Company as it does for any removal
-- ('last owner cannot be removed or demoted') and then none of the person's memberships changes. The person's username and
-- bio, which are about them alone, are let go with it. A function and not the members policy, since only a Company's
-- managers update its members, and a Contributor or a Viewer must be able to leave. The same transaction closes the
-- person's sign-in (banned_until far ahead, as the legacy role agents' is: other rows still name the identity, so it is not
-- deleted), so no step is left pending if a later one fails and an invitation cannot give a closed identity a seat again.
-- The install's owner is refused, since nothing hands the install-wide controls (Update now) to another person yet. The
-- route that calls it (app/api/account/route.ts) then ends the person's sessions and takes their Agent marks off.
create function public.delete_my_account() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 update public.members set removed_at = now() where person_id = me and removed_at is null;
 -- After the removal, so a last Administrator is told so first; either refusal rolls the whole transaction back.
 if exists(select 1 from public.install_owner where person_id = me) then raise exception 'install owner cannot be removed' using errcode = 'P0001'; end if;
 update public.people set username = null, bio = null where id = me;
 -- The auth server reads banned_until into a time of its own, so the ban is a date far ahead, not 'infinity'.
 update auth.users set banned_until = '2999-12-31 00:00:00+00' where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
