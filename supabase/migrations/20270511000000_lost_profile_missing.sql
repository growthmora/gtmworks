-- #1058 (spec #1054, ADR 0040): a profile the Engine lost is shown as missing and is not made again, and the code that
-- served only installs from before ADR 0016 is gone. This first step keeps the previous release serving on its own
-- functions (ADR 0023): it adds the one reader that names the Agent on a Company's own profile from the Engine's own
-- naming rule, and stops listing the old `default` profile's move as work, since this release has no code that moves an
-- Agent between profiles. Its cutover (20270511000001_lost_profile_missing_cutover.sql) stops the keeper record being
-- read, once the previous release no longer serves. Nothing is dropped and no row is deleted.

-- The Agent on a Company's own profile `co-<company id>`, as the Engine names it: the main Agent when it runs there,
-- else the oldest Agent on it. This is the fallback the keeper record already had, named once so the cutover can drop the
-- record's read without changing any caller.
create or replace function public.company_profile_agent(c uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select a.id from public.hermes_agents a
 where a.company_id=c and a.profile=public.company_engine_profile(c)
 order by a.is_default desc,a.created_at nulls first,a.id limit 1;
$$;
revoke all on function public.company_profile_agent(uuid) from public,anon,authenticated,service_role;
grant execute on function public.company_profile_agent(uuid) to service_role;

-- A new Company's shared space and its own profile are the work this release makes (#1057). An Agent is never moved from
-- an old profile: the update refuses an install that still holds one before it changes anything (#1058), so `move` is
-- always false and the same shape is kept for the release that reads it.
create or replace function public.company_profile_make_work() returns table(company_id uuid, profile text, made boolean, space_made boolean, attach boolean, move boolean)
language sql stable security definer set search_path='' as $_$
 select w.id,public.company_engine_profile(w.id),w.made,w.space_made,w.attach,false from (
  select c.id,
   exists(select 1 from public.company_profiles p where p.company_id=c.id) as made,
   exists(select 1 from public.company_shared_spaces s where s.company_id=c.id) as space_made,
   not exists(select 1 from public.hermes_agents a where a.company_id=c.id) as attach
  from public.companies c
  where exists(select 1 from public.members m where m.company_id=c.id and m.role='owner' and m.removed_at is null)) w
 where not w.made or not w.space_made or w.attach
 order by (w.made and w.space_made and not w.attach),
  case when w.made and w.space_made and not w.attach then md5(w.id::text||date_trunc('minute',now())::text) end,w.id
 limit 100;
$_$;
revoke all on function public.company_profile_make_work() from public,anon,authenticated;
grant execute on function public.company_profile_make_work() to service_role;
