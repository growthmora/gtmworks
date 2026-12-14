-- #3180: every Activity line about one Company, Agent and App is written under the same lock, and stamped with the time
-- it is written. The repair (record_app_connected_missing) and a turn-off or removal (record_app_disconnected) already
-- took the lock; an ordinary Add's line (record_app_connected) took neither, so an Off waiting for a repair's lock could
-- be stamped after a later re-Add's On that did not wait: Activity then ended on Off while Hermes had the App on. All
-- three writers wait for the same lock now, and each stamps its row with clock_timestamp() after it, so the log's order
-- is the order Hermes saw, never the order the transactions happened to start in. Same signatures, grants and meanings
-- otherwise, so this is no cutover (ADR 0023).
--
-- The three- and four-argument forms are what a previous release still calls; they are ordered alike.

create or replace function public.record_app_connected(c uuid, app_key text, agent uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_connected.agent::text,0));
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,created_at)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected.agent,clock_timestamp());
end $$;

create or replace function public.record_app_connected(c uuid, app_key text, agent uuid, env_names text[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names) not between 1 and 20 or array_position(env_names,null) is not null
  or array_to_string(env_names,' ') !~ '^[A-Z_][A-Z0-9_]{0,63}( [A-Z_][A-Z0-9_]{0,63})*$') then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_connected.agent::text,0));
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,created_at)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected.agent,record_app_connected.env_names,clock_timestamp());
end $$;

create or replace function public.record_app_connected(c uuid, app_key text, agent uuid, env_names text[], was text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names)) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if was is not null and was not in ('absent','off','on') then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_connected.agent::text,0));
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,created_at)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected.agent,nullif(record_app_connected.env_names,'{}'),record_app_connected.was,clock_timestamp());
end $$;
