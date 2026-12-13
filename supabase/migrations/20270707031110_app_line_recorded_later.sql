-- #3111: an Add's Activity line that a later step wrote (#3042, record_app_connected_missing) is marked as written later,
-- and is never written after a turn-off or removal logged since that step began.
--
-- The line a later step writes names the person who finished it and when, not the Add that turned the App on, whose actor
-- and time are gone: `app_recorded_later` marks it, and the log carries it as `recorded_later`, so the App's history
-- (lib/app-history.mjs) reads an App whose first line is such a one as added by someone unknown, never "Added by" whoever
-- finished it. Nothing is back-filled: a line written before this has no mark.
--
-- The step reads the Agent's profile in the Engine and finds the server on, then asks for the line. Between the two,
-- another tab or Administrator can turn it off and log that; the line would then say On after an Off while the server
-- stays off. The step passes when it began (`began`, before its profile read), and a turn-off or removal for that Agent
-- logged at or after it writes no line. `began` is the web process's clock and the log's time the database's: an Off
-- logged up to five seconds before `began` counts as after it, so a web clock a little ahead never lets a stale On
-- through. A step that finds the server on just after an Off is the doubtful case: it writes nothing and answers null,
-- apart from false (a line saying it is on is there already), so the page keeps its button and asks for a later press.
--
-- The repair and a turn-off or removal for one Agent and App take one lock, and each stamps its row with the time it
-- writes it, after the lock (clock_timestamp()), not its transaction's start: an Off that commits while the repair reads
-- is waited for and seen, and an Off that waits for the repair sorts after it. The log's order is the order they wrote. The four-argument form the previous release calls has no start time, and keeps
-- deciding by the latest line alone. The log's own rows decide (ADR 0033); nothing new is stored but the mark.

alter table public.company_audit
 add column app_recorded_later boolean,
 add constraint company_audit_app_recorded_later check (app_recorded_later is null or (app_recorded_later and action='app_connected'));

create or replace function public.log_company_change() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),(select name from public.people where id=new.actor_id),
   'company',new.action,case when new.action='agent_level_changed' then jsonb_build_object('old_level',new.old_level,'new_level',new.new_level)
    when new.action='company_knowledge_changed' then jsonb_build_object('part',new.knowledge_part,'cleared',new.knowledge_cleared)
    when new.action in ('app_connected','app_disconnected','app_keys_replaced') then jsonb_build_object('app',new.app)
     ||case when new.agent_id is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object('agent_name',(select a.name from public.hermes_agents a where a.id=new.agent_id))) end
     ||case when new.env_names is null then '{}'::jsonb else jsonb_build_object('keys',to_jsonb(new.env_names)) end
     ||jsonb_strip_nulls(jsonb_build_object('was',new.app_was,'now',new.app_now,'recorded_later',case when new.app_recorded_later then true end))
    when new.action in ('tool_key_entered','tool_key_replaced','tool_key_removed') then jsonb_build_object('keys',to_jsonb(new.env_names))
    when new.action='business_line_made' then jsonb_build_object('slug',new.line_slug,'name',new.new_name)
    when new.action='business_line_edited' then jsonb_build_object('slug',new.line_slug,'old_name',new.old_name,'name',new.new_name)
    when new.action='business_line_removed' then jsonb_build_object('slug',new.line_slug,'name',new.old_name)
    when new.action in ('skill_hub_installed','skill_hub_updated','skill_hub_removed') then jsonb_build_object('skill',new.skill)
     ||case when new.agent_id is null then jsonb_build_object('for','company') else jsonb_strip_nulls(jsonb_build_object('for','agent','agent_name',(select a.name from public.hermes_agents a where a.id=new.agent_id))) end
    when new.action in ('live_voice_on','live_voice_off') then '{}'::jsonb
    when new.action in ('subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed') then jsonb_build_object('provider',new.provider)
    when new.action='provider_switched' then jsonb_build_object('provider',new.provider,'from_name',new.from_name,'to_name',new.to_name)
    when new.action='fallback_model_used' then jsonb_build_object('from_provider',new.from_provider,'from_model',new.from_model,'to_provider',new.to_provider,'to_model',new.to_model)
    when new.action like 'board\_%' then jsonb_strip_nulls(jsonb_build_object('slug',new.board_slug,'name',new.new_name,'old_name',new.old_name))
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;

create function public.record_app_connected_missing(c uuid, app_key text, agent uuid, env_names text[], began timestamptz)
 returns boolean language plpgsql security definer set search_path='' as $$
declare latest record;
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names)) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected_missing.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||agent::text,0));
 -- A line the Apps screen wrote names its Agent on its audit row; one the main Agent wrote names it on the log row.
 select g.action, g.details->>'now' as now, g.created_at into latest from public.company_log g
  left join public.company_audit a on g.source='company_audit' and a.id=g.source_id
  where g.company_id=c and g.subject='company' and g.action in ('app_connected','app_disconnected') and g.details->>'app'=app_key
   and coalesce(g.agent_id,a.agent_id)=record_app_connected_missing.agent
  order by g.created_at desc, g.id desc limit 1;
 if latest.action='app_connected' then return false; end if;
 -- A turn-off or removal logged since the step began came after its profile read: the App may be off now.
 if latest.action='app_disconnected' and began is not null and latest.created_at>=began-interval '5 seconds' then return null; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,app_recorded_later,created_at)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected_missing.agent,nullif(record_app_connected_missing.env_names,'{}'),
   case when latest.now in ('off','absent') then latest.now else 'absent' end,true,clock_timestamp());
 return true;
end $$;
revoke all on function public.record_app_connected_missing(uuid,text,uuid,text[],timestamptz) from public, anon;
grant execute on function public.record_app_connected_missing(uuid,text,uuid,text[],timestamptz) to authenticated;

-- The previous release's form: no start time, the same mark.
create or replace function public.record_app_connected_missing(c uuid, app_key text, agent uuid, env_names text[])
 returns boolean language sql security definer set search_path='' as $$
 select public.record_app_connected_missing(c,app_key,agent,env_names,null::timestamptz);
$$;

-- A turn-off or removal for one Agent takes the repair's lock and stamps its row when it writes it (above).
create or replace function public.record_app_disconnected(c uuid, app_key text, agent uuid, env_names text[], was text, now text)
 returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names))
  then raise exception 'appsInvalid' using errcode='22023'; end if;
 if (was is not null and was not in ('off','on')) or (now is not null and now not in ('absent','off')) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_disconnected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('app_connected_missing:'||c::text||':'||app_key||':'||record_app_disconnected.agent::text,0));
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,app_now,created_at)
  values (c,auth.uid(),'app_disconnected',app_key,record_app_disconnected.agent,nullif(record_app_disconnected.env_names,'{}'),record_app_disconnected.was,record_app_disconnected.now,clock_timestamp());
end $$;
