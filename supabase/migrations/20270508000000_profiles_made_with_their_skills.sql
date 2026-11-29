-- #1057 (spec #1054, ADR 0040): what is an Agent's own is written once, when its profile is made, and nothing writes or
-- checks it again. The code that makes a profile writes its Run key, its start folder, the line that reads the Company's
-- shared Skills folder and its lock on the shared Skill: the make-Agent tool inside the Engine for an Agent, the worker
-- for the Company's own profile, the main Agent's, right after it made the Company's shared space with its Company
-- knowledge empty and locked. Nothing confirms any of it afterwards, so the records of what was written and confirmed
-- decide nothing any more. This first step adds company_profile_make_work, which lists each Company whose shared space or
-- own profile is not made yet, and the attach and move of the old `default` profile as before, with no flag but "made"
-- (the row of each record). Its cutover (20270508000001_profiles_made_with_their_skills_cutover.sql) stops the readers
-- that decide whether a Run starts from waiting for a confirmation, once the previous release no longer serves.
-- A row of company_shared_spaces stays the record that the space is made, because the Provider keys' exception names the
-- space by it (company_key_profiles, agent_key_wait_work); its seen_at and the profiles' skills_shared, tools_confirmed
-- and tools_pending are read by no product code.
--
-- Only adds (ADR 0023): the previous release's work functions for Company and Agent profiles and for the shared Skills,
-- and its record functions, stay with their arguments and meaning, so an update that fails keeps that release serving. Until the cutover, a new Company's or Agent's Run may wait
-- on the previous readers for the seconds of the app's health check. Nothing is dropped.

create function public.company_profile_make_work() returns table(company_id uuid, profile text, made boolean, space_made boolean, attach boolean, move boolean)
language sql stable security definer set search_path='' as $_$
 select w.id,public.company_engine_profile(w.id),w.made,w.space_made,w.attach,w.move from (
  select c.id,
   exists(select 1 from public.company_profiles p where p.company_id=c.id) as made,
   exists(select 1 from public.company_shared_spaces s where s.company_id=c.id) as space_made,
   not exists(select 1 from public.hermes_agents a where a.company_id=c.id) as attach,
   exists(select 1 from public.hermes_agents a where a.company_id=c.id and a.profile<>public.company_engine_profile(c.id) and a.profile !~ '^ag-[0-9a-f]{32}$') as move
  from public.companies c
  where exists(select 1 from public.members m where m.company_id=c.id and m.role='owner' and m.removed_at is null)) w
 where not w.made or not w.space_made or w.attach or w.move
 order by (w.made and w.space_made and not w.attach),
  case when w.made and w.space_made and not w.attach then md5(w.id::text||date_trunc('minute',now())::text) end,w.id
 limit 100;
$_$;
revoke all on function public.company_profile_make_work() from public,anon,authenticated;
grant execute on function public.company_profile_make_work() to service_role;
