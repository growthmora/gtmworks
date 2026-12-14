-- #3180: every Activity line about one Company, Agent and App is written under the same lock, and stamped with the time
-- it is written. The repair (record_app_connected_missing) and a turn-off or removal (record_app_disconnected) already
-- took the lock; an ordinary Add's line (record_app_connected) took neither, so an Off waiting for a repair's lock could
-- be stamped after a later re-Add's On that did not wait: Activity then ended on Off while Hermes had the App on. All
-- three writers wait for the same lock now, and each stamps its row with clock_timestamp() after it, so the log's order
-- is the order Hermes saw, never the order the transactions happened to start in. Same signatures, grants and meanings
-- otherwise, so this is no cutover (ADR 0023).
--
-- The three- and four-argument forms are what a previous release still calls; they are ordered alike.
--
-- The second part is the Write the line step's correction: when a turn-off changed Hermes but its own line could not be
-- written, the step reads the profile again after its repaired On and corrects the log with the Off it finds. That row
-- is marked as written later, never as a turn-off the person who pressed performed, and it is written only while the
-- repaired On is still the latest line, so a later Add's On is never followed by an Off observed before it. A turn-off
-- whose own line arrives after that correction writes none while the correction it missed is the newest line and was
-- written since it changed Hermes: one turn-off leaves one Off, whichever of the two is written first.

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

-- #3180: the Write the line step's repair finds the App off when a turn-off changed Hermes but its own line could not be
-- written. The Off it corrects the log with is a record of a state, not of an act: it is marked as written later, as the
-- repaired On is (#3111), so it is never read as a turn-off the person who pressed performed.
alter table public.company_audit drop constraint company_audit_app_recorded_later;
alter table public.company_audit add constraint company_audit_app_recorded_later
 check (app_recorded_later is null or (app_recorded_later and action in ('app_connected','app_disconnected')));

-- That Off is written only while the latest line for the Company, Agent and App is the repaired On this step just wrote.
-- An ordinary On after it is a later Add, whose own read of the App is newer than this step's, so this step's Off is
-- never stamped after it; an Off already logged is not written twice. The lock orders it with the other writers, and it
-- stamps its row with clock_timestamp(). False: a newer line stands, and this step writes none.
create function public.record_app_disconnected_missing(c uuid, app_key text, agent uuid, env_names text[], was text, now text)
 returns boolean language plpgsql security definer set search_path='' as $$
declare latest record;
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names))
  then raise exception 'appsInvalid' using errcode='22023'; end if;
 if (was is not null and was not in ('off','on')) or (now is not null and now not in ('absent','off')) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_disconnected_missing.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_disconnected_missing.agent::text,0));
 -- A line the Apps screen wrote names its Agent on its audit row; one the main Agent wrote names it on the log row.
 select g.action, g.details->>'recorded_later' as later into latest from public.company_log g
  left join public.company_audit a on g.source='company_audit' and a.id=g.source_id
  where g.company_id=c and g.subject='company' and g.action in ('app_connected','app_disconnected') and g.details->>'app'=app_key
   and coalesce(g.agent_id,a.agent_id)=record_app_disconnected_missing.agent
  order by g.created_at desc, g.id desc limit 1;
 -- Only the repair's own line is corrected; no row (latest is null) answers the same.
 if latest.action is distinct from 'app_connected' or latest.later is distinct from 'true' then return false; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,app_now,app_recorded_later,created_at)
  values (c,auth.uid(),'app_disconnected',app_key,record_app_disconnected_missing.agent,nullif(record_app_disconnected_missing.env_names,'{}'),
   record_app_disconnected_missing.was,record_app_disconnected_missing.now,true,clock_timestamp());
 return true;
end $$;
revoke all on function public.record_app_disconnected_missing(uuid,text,uuid,text[],text,text) from public, anon;
grant execute on function public.record_app_disconnected_missing(uuid,text,uuid,text[],text,text) to authenticated;

-- The other order of the same race: a turn-off changes Hermes, and while its own line is on its way the Write the line
-- step's correction writes the Off first. The turn-off's own line then writes none while the newest line is that
-- later-written Off for the same act, written since its own Hermes change: one Off for one turn-off, never two. The same
-- act is the correction's: it always says the profile held the App on (`was='on'`) and left it off or absent (`now`), so
-- a turn-off, or a Remove, from an App already off is a different act and writes its line, even within the five seconds.
-- The six-argument form the previous release calls is left as it is (no start time, no skip), as #3111 left its own.
create function public.record_app_disconnected(c uuid, app_key text, agent uuid, env_names text[], was text, now text, after timestamptz)
 returns void language plpgsql security definer set search_path='' as $$
declare latest record;
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names))
  then raise exception 'appsInvalid' using errcode='22023'; end if;
 if (was is not null and was not in ('off','on')) or (now is not null and now not in ('absent','off')) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_disconnected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_disconnected.agent::text,0));
 -- A line the Apps screen wrote names its Agent on its audit row; one the main Agent wrote names it on the log row.
 select g.action, g.details->>'recorded_later' as later, g.details->>'now' as now, g.created_at into latest from public.company_log g
  left join public.company_audit a on g.source='company_audit' and a.id=g.source_id
  where g.company_id=c and g.subject='company' and g.action in ('app_connected','app_disconnected') and g.details->>'app'=app_key
   and coalesce(g.agent_id,a.agent_id)=record_app_disconnected.agent
  order by g.created_at desc, g.id desc limit 1;
 -- The correction observed the state this turn-off just made, and it is already the newest line: no second Off for the
 -- same act. The five seconds cover a web clock that reads a little before the database's, as #3111's repair does.
 if was='on' and latest.action='app_disconnected' and latest.later='true' and latest.now is not distinct from now
  and after is not null and latest.created_at>=after-interval '5 seconds' then return; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,app_now,created_at)
  values (c,auth.uid(),'app_disconnected',app_key,record_app_disconnected.agent,nullif(record_app_disconnected.env_names,'{}'),record_app_disconnected.was,record_app_disconnected.now,clock_timestamp());
end $$;
revoke all on function public.record_app_disconnected(uuid,text,uuid,text[],text,text,timestamptz) from public, anon;
grant execute on function public.record_app_disconnected(uuid,text,uuid,text[],text,text,timestamptz) to authenticated;
