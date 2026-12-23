-- #124: the Engine profiles a Company's Provider keys reach name an Agent only to a reader who sees it, as every other list
-- of its Agents does (can_see_agent). Any Member still reads which profiles are the Company's (as company_engine_target
-- answers), a hidden Agent's with no Agent beside it; an Administrator, who alone sets a key, sees them all. A cutover made this
-- function last, so a cutover remakes it.
create or replace function public.company_key_profiles(c uuid) returns table(profile text, kind text, agent uuid, name text)
 language sql stable security definer set search_path = '' as $$
 select x.profile,x.kind,x.agent,x.name from (
  select s.profile,'space' as kind,null::uuid as agent,null::text as name,0 as rank from public.company_shared_spaces s where s.company_id=c
  union all
  select p.profile,'company',k.id,k.name,1 from public.company_profiles p
   left join public.hermes_agents k on k.company_id=c and k.id=public.company_profile_keeper(c) and public.can_see_agent(c,k.id)
    where p.company_id=c
  union all
  select o.profile,'agent',case when s.seen then a.id end,case when s.seen then a.name end,2 from public.hermes_agents a cross join lateral (select public.can_see_agent(c,a.id) as seen) s
   cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
   where a.company_id=c and o.profile is not null
 ) x
 where public.is_member(c) and exists(select 1 from public.company_profiles p where p.company_id=c)
 order by x.rank,x.profile;
$$;
