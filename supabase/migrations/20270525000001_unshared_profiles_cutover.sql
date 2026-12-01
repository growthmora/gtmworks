-- #1074, the cutover (ADR 0023): the release this one replaced has stopped serving, so its record of which profiles it
-- had pointed at the Company's shared Skills folder is final. scripts/install.sh applies this step once this release's
-- app and worker answer. The profiles that record still marks unshared are listed here, once: the Company's own profiles
-- and the Agents' profiles that release had made (their tools confirmed or pending). This is the one read of the
-- switched-off flag, and it is the update's, not product code's. The worker's first start, which asks every minute
-- until this has run, then shares each one (lib/profile-shares.mjs). A profile made by this release before this step
-- may be listed too: it was made with its line and lock, so sharing it again writes nothing new.
-- Nothing is dropped and no row of the old records is changed.

-- A cutover never lands in the transaction that applied its first step: an installer from before ADR 0023 applies every
-- migration in one transaction while the release it runs keeps serving, which could still make a profile it had not
-- shared. It fails here, the whole transaction rolls back, and that release keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270525000000_unshared_profiles.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- The flag means "not shared yet" only on a database the release with keepSharedSkills last served: #1057 stopped
-- writing it, so a profile made since keeps its default, false, though it was made with its line and lock. The list is
-- taken only when this same update applied #1057's cutover (it runs in this transaction); an install that already ran a
-- release with #1057 lists nothing, and a line an Administrator removed there stays removed. A database the installer
-- did not migrate (the local stack, the tests) has no record of its migrations, and is listed.
do $$ declare listed boolean:=true; begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  listed:=exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270508000001_profiles_made_with_their_skills_cutover.sql' and m.xmin=pg_current_xact_id()::xid);
 end if;
 if listed then
  insert into public.unshared_profiles(company_id,profile)
   select p.company_id,p.profile from public.company_profiles p where not p.skills_shared
   union
   select p.company_id,p.profile from public.agent_profiles p where (p.tools_confirmed or p.tools_pending) and not p.skills_shared
  on conflict (profile) do nothing;
 end if;
end $$;

create or replace function public.unshared_profile_work() returns table(company_id uuid, profile text, folder text)
language sql stable security definer set search_path='' as $$
 select u.company_id,u.profile,s.folder from public.unshared_profiles u
 left join public.company_shared_spaces s on s.company_id=u.company_id
 where u.shared_at is null
  and (u.profile=public.company_engine_profile(u.company_id)
   or exists(select 1 from public.hermes_agents a where a.company_id=u.company_id and a.profile=u.profile))
 order by s.folder is null,u.company_id,u.profile;
$$;
