-- #2908 (#2609, #2593): an App's Activity log line says what the Agent's profile held before and what it holds now, read
-- from the profile at the moment of the change, never fixed by the action asked for: "from Not connected to On" for a first
-- turn-on, "from Off to On" for a switch back on, "from On to Off" for a switch-off and "from On to Not connected" for a
-- removal. gtmworks writes a line only for what changed: an App re-added to an Agent that has it, or a removal of an App
-- already gone, writes none (lib/company-apps.mjs, lib/company-servers.mjs). An App the main Agent gave a new Agent as it
-- made it is marked `made`, so the line says so and names who asked for that Agent (#2593); a give the person asked for by
-- name stays as it was. Rows already written keep their words: a row without `was` reads as before.
--
-- This step adds two nullable columns and replaces three functions with ones that take the new values as optional
-- arguments, so the previous release's calls, named and without them, still resolve and write what they wrote. A call
-- that names no keys passes the empty list by default; a call that names them as null is refused as before.

alter table public.company_audit
 add column app_was text,
 add column app_now text,
 add constraint company_audit_app_states check (
  (app_was is null or (action in ('app_connected','app_disconnected') and app_was in ('absent','off','on')))
  and (app_now is null or (action='app_disconnected' and app_now in ('absent','off'))));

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
     ||jsonb_strip_nulls(jsonb_build_object('was',new.app_was,'now',new.app_now))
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

-- One App turned on for one Agent. `was` is what the profile held: absent, off, or on (a new token or field given for an
-- Agent that has it). The three- and four-argument forms are replaced by this one, whose new arguments are optional.
drop function public.record_app_connected(uuid,text,uuid);
drop function public.record_app_connected(uuid,text,uuid,text[]);
create function public.record_app_connected(c uuid, app_key text, agent uuid, env_names text[] default '{}', was text default null)
 returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names)) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if was is not null and was not in ('absent','off','on') then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was)
  values (c,auth.uid(),'app_connected',app_key,record_app_connected.agent,nullif(record_app_connected.env_names,'{}'),record_app_connected.was);
end $$;
revoke all on function public.record_app_connected(uuid,text,uuid,text[],text) from public, anon;
grant execute on function public.record_app_connected(uuid,text,uuid,text[],text) to authenticated;

-- One App turned off (`now` off) or removed (`now` absent) for one Agent; `was` is what the profile held, when it was read.
drop function public.record_app_disconnected(uuid,text,uuid);
drop function public.record_app_disconnected(uuid,text,uuid,text[]);
create function public.record_app_disconnected(c uuid, app_key text, agent uuid, env_names text[] default '{}', was text default null, now text default null)
 returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or env_names is null or (cardinality(env_names)>0 and not public.app_env_names_ok(env_names))
  then raise exception 'appsInvalid' using errcode='22023'; end if;
 if (was is not null and was not in ('off','on')) or (now is not null and now not in ('absent','off')) then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_disconnected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names,app_was,app_now)
  values (c,auth.uid(),'app_disconnected',app_key,record_app_disconnected.agent,nullif(record_app_disconnected.env_names,'{}'),record_app_disconnected.was,record_app_disconnected.now);
end $$;
revoke all on function public.record_app_disconnected(uuid,text,uuid,text[],text,text) from public, anon;
grant execute on function public.record_app_disconnected(uuid,text,uuid,text[],text,text) to authenticated;

-- #2593: an App the main Agent gave a new Agent as it made it (the plugin's act names it `made`) says so: the line names the
-- main Agent, as it is called now, beside the person who asked for the Agent, the row's actor as before.
drop function public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision);
create function public.record_main_agent_app(c uuid, act text, actor uuid, agent uuid, app_key text, waiting boolean,
  acted_at double precision default null, made boolean default false) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' or waiting is null or made is null then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'appsAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_app:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if actor is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=actor)
  then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if acted_at is null then
  if not exists(select 1 from public.members m
    where m.company_id=c and m.person_id=actor and m.role='owner' and m.removed_at is null)
   then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 else
  if coalesce(
    (select coalesce(a.after_data->>'role',a.before_data->>'role') from public.member_audit a
      where a.company_id=c and a.person_id=actor and a.created_at <= to_timestamp(acted_at)
      order by a.created_at desc, a.id desc limit 1),
    (select m.role::text from public.members m where m.company_id=c and m.person_id=actor)
  ) <> 'owner'
   or exists(select 1 from public.members m where m.company_id=c and m.person_id=actor
     and m.removed_at is not null and m.removed_at <= to_timestamp(acted_at))
   then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'company',agent,'app_connected',
   jsonb_build_object('app',app_key,'agent_name',(select name from public.hermes_agents where id=agent),'given',true,'act',act)
    ||case when waiting then jsonb_build_object('waiting',true) else '{}'::jsonb end
    ||case when made then jsonb_build_object('made',true)||jsonb_strip_nulls(jsonb_build_object('main_name',
      (select a.name from public.hermes_agents a where a.company_id=c and a.is_default order by a.created_at limit 1))) else '{}'::jsonb end,
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision,boolean) from public, anon, authenticated;
grant execute on function public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision,boolean) to service_role;
