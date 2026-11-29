-- #1021 (ADR 0038): an Administrator's connect of a keyed command server names its keys in the Activity log, by name and
-- never by value; the column is `env_names`, since no column of the audit is named for a key (#124). The names are environment variable names (`[A-Z_][A-Z0-9_]{0,63}`, at most 20), kept only on a
-- connect. The three-argument writer stays as it is for a connect with no key and for the previous release: the
-- four-argument one has no default, so a call is never ambiguous between the two.
alter table public.company_audit add column env_names text[];
alter table public.company_audit add constraint company_audit_env_names check (env_names is null or (action='app_connected'
 and cardinality(env_names) between 1 and 20 and array_position(env_names,null) is null
 and array_to_string(env_names,' ') ~ '^[A-Z_][A-Z0-9_]{0,63}( [A-Z_][A-Z0-9_]{0,63})*$'));

create function public.record_app_connected(c uuid, app_key text, agent uuid, env_names text[]) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'appsNotAllowed' using errcode='42501'; end if;
 if coalesce(app_key,'') !~ '^[a-z][a-z0-9_-]{0,63}$' then raise exception 'appsInvalid' using errcode='22023'; end if;
 if env_names is null or (cardinality(env_names) not between 1 and 20 or array_position(env_names,null) is not null
  or array_to_string(env_names,' ') !~ '^[A-Z_][A-Z0-9_]{0,63}( [A-Z_][A-Z0-9_]{0,63})*$') then raise exception 'appsInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.company_app_agents(c) x where x.agent=record_app_connected.agent and x.own) then raise exception 'appsAgentNotOwn' using errcode='42501'; end if;
 insert into public.company_audit(company_id,actor_id,action,app,agent_id,env_names) values (c,auth.uid(),'app_connected',app_key,record_app_connected.agent,record_app_connected.env_names);
end $$;
revoke all on function public.record_app_connected(uuid,text,uuid,text[]) from public,anon,service_role;
grant execute on function public.record_app_connected(uuid,text,uuid,text[]) to authenticated;

-- The log row carries the names beside the app, so the Activity log reads them.
create or replace function public.log_company_change() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),(select name from public.people where id=new.actor_id),
   'company',new.action,case when new.action='agent_level_changed' then jsonb_build_object('old_level',new.old_level,'new_level',new.new_level)
    when new.action='company_knowledge_changed' then jsonb_build_object('part',new.knowledge_part,'cleared',new.knowledge_cleared)
    when new.action in ('app_connected','app_disconnected') then jsonb_build_object('app',new.app)
     ||case when new.agent_id is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object('agent_name',(select a.name from public.hermes_agents a where a.id=new.agent_id))) end
     ||case when new.env_names is null then '{}'::jsonb else jsonb_build_object('keys',to_jsonb(new.env_names)) end
    when new.action in ('subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed') then jsonb_build_object('provider',new.provider)
    when new.action='provider_switched' then jsonb_build_object('provider',new.provider,'from_name',new.from_name,'to_name',new.to_name)
    when new.action='fallback_model_used' then jsonb_build_object('from_provider',new.from_provider,'from_model',new.from_model,'to_provider',new.to_provider,'to_model',new.to_model)
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;
