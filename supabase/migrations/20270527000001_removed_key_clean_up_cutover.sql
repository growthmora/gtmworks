-- #1152: a key change's finish keeps, in a Company it leaves holding no key, the wait of each Agent on its own profile as
-- a clean-up, as settle_provider_key_holds does since 20270527000000_removed_key_clean_up.sql, which says why. A wait on
-- no profile of the Agent's own is deleted as before. This is a cutover because the cutover
-- 20270517000001_agent_profile_from_row_cutover.sql makes this function, and an install applies every cutover after
-- every other migration (ADR 0023); its signature and answer are unchanged.

create or replace function public.finish_provider_key_change(c uuid, key_provider text, now_held boolean, reached text[], answered boolean default true) returns text[]
 language plpgsql security definer set search_path to ''
as $_$
declare kept boolean;
begin
 if coalesce(key_provider,'') !~ '^[a-z0-9][a-z0-9._-]{0,63}$' then raise exception 'keyInvalid' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 -- A change whose begin the database did not take has no row yet: its finish records the hold all the same.
 insert into public.company_key_holds as h(company_id,provider,held,changing,uncertain,changed_at,version)
  values(c,key_provider,case when not answered then false else coalesce(now_held,false) end,false,coalesce(not answered,false),case when not answered then now() end,(select coalesce(max(k.version),0)+1 from public.company_key_holds k where k.company_id=c))
  -- An unanswered set keeps the hold the Company had: its mark holds the Company's Agents until the space settles it.
  on conflict (company_id,provider) do update set held=case when not answered then h.held else coalesce(now_held,h.held) end,changing=false,
   uncertain=case when not answered then true when answered and now_held then false else h.uncertain end,
   changed_at=case when not answered then now() else h.changed_at end,version=(select coalesce(max(k.version),0)+1 from public.company_key_holds k where k.company_id=c)
  returning h.held into kept;
 if not public.company_holds_provider_key(c) then
  -- A wait on an Agent's own profile stays as a clean-up (#1152): a worker pass may have written the key after this.
  delete from public.agent_key_waits w where w.company_id=c and public.agent_own_profile(c,w.agent_id) is null;
  return '{}';
 end if;
 if not coalesce(kept,false) then return '{}'; end if;
 delete from public.agent_key_waits w
  where w.company_id=c and public.agent_own_profile(c,w.agent_id)=any(coalesce(reached,'{}'));
 return array(select o.profile from public.agent_key_waits w cross join lateral (select public.agent_own_profile(w.company_id,w.agent_id) as profile) o
  where w.company_id=c and o.profile is not null order by w.id);
end $_$;
