-- #3042: an Add whose Activity log line could not be written can be finished. The Owner's own server is turned on for an
-- Agent in the Engine first and its line written after (lib/company-servers.mjs); when that write fails the server stays
-- on, and the next Add of the same server for that Agent finds it on and, since #2609, writes no line. This function is
-- what that next Add calls: it writes the Add's line only when the Company's log holds no line saying the App is on for
-- that Agent, that is when the latest app line for the Agent and the App is none or a turn-off or removal. An ordinary
-- repeated Add, whose first Add wrote its line, writes none. It answers whether it wrote one.
--
-- The line says what the profile held before as the log last left it (the latest turn-off's `now`, else absent), since
-- the Add that turned it on is gone; never "on" before it. One Add of one App for one Agent at a time decides, so two
-- retries at once write one line. The log's own rows decide, gtmworks's record of who did what (ADR 0033); the Engine is
-- not asked, and nothing new is stored.

create function public.record_app_connected_missing(c uuid, app_key text, agent uuid, env_names text[])
 returns boolean language plpgsql security definer set search_path='' as $$
declare latest record;
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names)) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected_missing.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||agent::text,0));
 -- A line the Apps screen wrote names its Agent on its audit row; one the main Agent wrote names it on the log row.
 select g.action, g.details->>'now' as now into latest from public.company_log g
  left join public.company_audit a on g.source='company_audit' and a.id=g.source_id
  where g.company_id=c and g.subject='company' and g.action in ('app_connected','app_disconnected') and g.details->>'app'=app_key
   and coalesce(g.agent_id,a.agent_id)=record_app_connected_missing.agent
  order by g.created_at desc, g.id desc limit 1;
 if latest.action='app_connected' then return false; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected_missing.agent,nullif(record_app_connected_missing.env_names,'{}'),
   case when latest.now in ('off','absent') then latest.now else 'absent' end);
 return true;
end $$;
revoke all on function public.record_app_connected_missing(uuid,text,uuid,text[]) from public, anon;
grant execute on function public.record_app_connected_missing(uuid,text,uuid,text[]) to authenticated;
