-- #1074 (spec #1054, vault decision 0094): a profile the previous release made but had not yet pointed at the Company's
-- shared Skills folder when the update stopped it is shared once, by the first start after the update. That release made
-- a profile in one loop and shared it in another, every two seconds (keepSharedSkills), recording each one shared in its
-- skills_shared flag; this release writes the line and the lock when a profile is made and never again (#1057). A
-- profile caught between the two would otherwise run without Company knowledge and without its lock.
-- The list is taken once, by the cutover (20270525000001_unshared_profiles_cutover.sql), when the previous release has
-- stopped serving, so its flags are final and it can make no more profiles: product code never reads the flag. The
-- worker's first start shares each listed profile (lib/profile-shares.mjs) and records it, so a later start, and a line
-- an Administrator removes afterwards in the Engine's own dashboard, are left alone. A profile made after the update is
-- never listed: it is made with its line and lock.
--
-- Only adds (ADR 0023): nothing the previous release calls changes. Until the cutover the list is not taken, and the work
-- function says so; the worker asks again a minute later.

create table public.unshared_profiles (
 profile text primary key check (profile ~ '^(co|ag)-[0-9a-f]{32}$'),
 company_id uuid not null references public.companies(id) on delete cascade,
 shared_at timestamptz
);
alter table public.unshared_profiles enable row level security;
revoke all on table public.unshared_profiles from anon, authenticated, service_role;

-- Each listed profile not shared yet that is still its Company's own or an Agent's own, with the folder of its Company's
-- shared space, null while the space is not made (the worker's one loop makes it). Before the cutover it refuses with
-- unsharedProfilesNotListed: the list is not taken yet.
create function public.unshared_profile_work() returns table(company_id uuid, profile text, folder text)
language plpgsql stable security definer set search_path='' as $$
begin
 raise exception 'unsharedProfilesNotListed' using errcode='55000';
end $$;
revoke all on function public.unshared_profile_work() from public, anon, authenticated, service_role;
grant execute on function public.unshared_profile_work() to service_role;

-- A listed profile is shared: true the first time, false when it was recorded already or is not listed.
create function public.record_profile_shared(engine_profile text) returns boolean
language sql security definer set search_path='' as $$
 with done as (update public.unshared_profiles u set shared_at=now() where u.profile=engine_profile and u.shared_at is null returning 1)
 select exists(select 1 from done);
$$;
revoke all on function public.record_profile_shared(text) from public, anon, authenticated, service_role;
grant execute on function public.record_profile_shared(text) to service_role;
