-- #1152: a removed key could stay on a new Agent. The worker gives an Agent made during a key change the Company's keys
-- (lib/engine/agents.mjs giveProviders) while the web server changes them, two processes the in-process key queue cannot
-- order. A pass that revealed a key before a removal could write it after; when that removal left the Company no key,
-- its finish deleted every wait, so when the Engine then failed the pass's one clean-up request, no later pass came: the
-- key stayed on the Agent until the Owner removed it again.
--
-- So a Company found to hold no key keeps the wait of each Agent on its own profile, as a clean-up. It holds no Run and
-- shows nowhere: a Run's refusal, the Agent's face and "Waiting on you" read a wait only while the Company holds a
-- key, as before. agent_key_clean_work lists these for the worker, which takes from the profile every Provider's and
-- tool's key the space no longer holds and then ends the wait with release_agent_key_wait, which refuses a release a
-- key change overtook, so the next pass reads the space again. A wait on no profile of the Agent's own has nothing to
-- clean and is deleted as before. A key set later finds the wait as any wait: the set ends it once it reaches the profile.
--
-- ADR 0023: both functions keep their signatures and answers; the previous release's worker does not read the new list,
-- so a wait it leaves holds nothing until this release's worker ends it.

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

create or replace function public.settle_provider_key_holds(c uuid, held text[], seen bigint default null::bigint) returns void
 language plpgsql security definer set search_path to ''
as $_$
declare since timestamptz:=now()-interval '10 minutes';
begin
 if held is null then raise exception 'keyInvalid' using errcode='22023'; end if;
 -- A read taken before a change began or ended in another process says nothing about that change. Checked and applied
 -- under the lock begin and finish take, so no change ends between the check and the update.
 if settle_provider_key_holds.seen is not null then perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0)); end if;
 if settle_provider_key_holds.seen is not null and exists(select 1 from public.company_key_holds k where k.company_id=c and k.version>settle_provider_key_holds.seen) then return; end if;
 -- Each row's new values are computed once, from the row as read; a row another change wrote meanwhile is a newer row
 -- (ctid), left as that change wrote it for the next read. A row left as it was is not written, and no lock is taken, so
 -- a page read queues behind no other Company's Agents or key changes.
 update public.company_key_holds h set held=n.held,changing=false,uncertain=n.uncertain
  from (select k.ctid as row_at,coalesce(k.provider=any(settle_provider_key_holds.held),false) as held,
    k.uncertain and coalesce(k.changed_at>since,false) and not coalesce(k.provider=any(settle_provider_key_holds.held),false) as uncertain
   from public.company_key_holds k where k.company_id=c and not (k.changing and coalesce(k.changed_at>since,false))) n
  where h.ctid=n.row_at and (h.held,h.changing,h.uncertain) is distinct from (n.held,false,n.uncertain);
 insert into public.company_key_holds(company_id,provider,held,changing)
  select c,p,true,false from unnest(settle_provider_key_holds.held) p where p ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
  on conflict (company_id,provider) do nothing;
 if not public.company_holds_provider_key(c) then
  -- The lock Agents are made under, so no Agent is made waiting meanwhile; a change begun before it was taken is seen here.
  perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
  -- A wait on an Agent's own profile stays as a clean-up (#1152), as finish_provider_key_change keeps it.
  delete from public.agent_key_waits w where w.company_id=c and not public.company_holds_provider_key(c)
   and public.agent_own_profile(c,w.agent_id) is null;
 end if;
end $_$;

-- Each wait the worker cleans up: one on an Agent's own profile in a Company holding no key, with the Company's space
-- and its change count, which release_agent_key_wait checks.
create function public.agent_key_clean_work() returns table(company_id uuid, agent_id uuid, profile text, space text, seen bigint)
 language sql stable security definer set search_path to ''
as $$
 select w.company_id,w.agent_id,o.profile,s.profile,
  (select coalesce(max(h.version),0) from public.company_key_holds h where h.company_id=w.company_id)
 from public.agent_key_waits w
 cross join lateral (select public.agent_own_profile(w.company_id,w.agent_id) as profile) o
 join public.company_shared_spaces s on s.company_id=w.company_id
 where o.profile is not null and not public.company_holds_provider_key(w.company_id)
 order by w.id;
$$;
revoke all on function public.agent_key_clean_work() from public,anon,authenticated;
grant execute on function public.agent_key_clean_work() to service_role;
