-- #4988: a message a provider's rate limit ended is sent again at the limit's reset, up to a day later or more, by the server
-- with no page open and no session of its writer. Its model is checked then against what the Company's switched-on Providers
-- offer, and a Provider an Administrator switched off while it waited must read as off. What that read asks the database
-- (which profiles are the Company's, its shared space, the Providers' switches) is a signed-in Member's alone, so the
-- server gets one read of its own.

-- What lib/provider-models.mjs reads of the database to say what the Company's switched-on Providers offer, in one answer:
-- the profiles as company_engine_target answers a Member (supabase/tests/company_model_access.sql keeps the two the same),
-- the shared space's profile as company_key_profiles does (null before the worker makes it and the Company's own profile) and each Provider's place and switch. No credential is in
-- it. The server's alone.
create function public.company_model_access(c uuid) returns jsonb
 language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'profile',(select p.profile from public.company_profiles p where p.company_id=c),
  'profiles',coalesce((select jsonb_agg(x.profile order by x.own desc, x.profile) from (
    select p.profile, true as own from public.company_profiles p where p.company_id=c
    union all
    select o.profile, false from public.hermes_agents a cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
     where a.company_id=c and o.profile is not null) x),'[]'::jsonb),
  'space',(select s.profile from public.company_shared_spaces s where s.company_id=c
   and exists(select 1 from public.company_profiles p where p.company_id=c)),
  'order',coalesce((select jsonb_agg(jsonb_build_object('provider',o.provider,'account',o.account,'place',o.place,'enabled',o.enabled) order by o.provider,o.account)
   from public.provider_order o where o.company_id=c),'[]'::jsonb));
$$;
revoke all on function public.company_model_access(uuid) from public;
grant execute on function public.company_model_access(uuid) to service_role;
