-- #1132 (spec #1126, vault decision 0099): an Administrator enters, replaces or removes a key the Company's tools use, and
-- the Activity log says who did which, by the key's name and never its value. Each is its own action and names its one
-- key in env_names, as a command server's replaced key does (#1023). The key's own records reuse the Provider keys'
-- (company_key_holds, company_key_unfinished, begin/finish_provider_key_change) under its hold name `tool.<name>`, so no
-- table is added. Only adds: the previous release writes none of the new actions and runs against this schema.
alter table public.company_audit drop constraint company_audit_action_check;
alter table public.company_audit add constraint company_audit_action_check check (action in ('company_renamed','agent_level_changed','company_knowledge_changed','app_connected','app_disconnected','app_keys_replaced','subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed','provider_switched','fallback_model_used','tool_key_entered','tool_key_replaced','tool_key_removed'));
alter table public.company_audit drop constraint company_audit_env_names;
alter table public.company_audit add constraint company_audit_env_names check ((env_names is null and action not in ('app_keys_replaced','tool_key_entered','tool_key_replaced','tool_key_removed'))
 or (env_names is not null and action in ('app_connected','app_disconnected','app_keys_replaced','tool_key_entered','tool_key_replaced','tool_key_removed')
 and cardinality(env_names) between 1 and 20 and array_position(env_names,null) is null
 and array_to_string(env_names,' ') ~ '^[A-Z_][A-Z0-9_]{0,63}( [A-Z_][A-Z0-9_]{0,63})*$'));
alter table public.company_audit drop constraint company_audit_values;
alter table public.company_audit add constraint company_audit_values check (
 (action='company_renamed' and old_name is not null and new_name is not null)
 or (action='agent_level_changed' and old_level between 1 and 3 and new_level between 1 and 3)
 or (action='company_knowledge_changed' and knowledge_part is not null and knowledge_cleared is not null)
 or (action in ('app_connected','app_disconnected','app_keys_replaced') and app is not null)
 or (action in ('subscription_connected','subscription_disconnected') and provider in ('openai-codex','anthropic'))
 or (action in ('provider_key_set','provider_key_removed') and provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$')
 or (action in ('tool_key_entered','tool_key_replaced','tool_key_removed') and cardinality(env_names)=1)
 or (action='provider_switched' and actor_id is null and switch_id is not null and from_account is not null and to_account is not null and from_name is not null and to_name is not null
  and provider in ('openai-codex','anthropic') and switch_id ~ '^[0-9a-f]{32}$' and from_account ~ '^[A-Za-z0-9_-]{1,64}$' and to_account ~ '^[A-Za-z0-9_-]{1,64}$' and from_account<>to_account
  and from_name=btrim(from_name) and char_length(from_name) between 1 and 80 and from_name !~ '[[:cntrl:]]'
  and to_name=btrim(to_name) and char_length(to_name) between 1 and 80 and to_name !~ '[[:cntrl:]]')
 or (action='fallback_model_used' and actor_id is null and run_id is not null and from_provider is not null and from_model is not null and to_provider is not null and to_model is not null
  and run_id ~ '^[\w.:-]{1,200}$' and from_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$' and to_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
  and from_model ~ '^[^\s[:cntrl:]]{1,200}$' and to_model ~ '^[^\s[:cntrl:]]{1,200}$' and (from_provider,from_model) is distinct from (to_provider,to_model)));

-- One tool's key changed, by an active Owner (Administrator): entered (the Company held none), replaced, or removed.
create function public.record_tool_key_change(c uuid, key_name text, change text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'toolKeyNotAllowed' using errcode='42501'; end if;
 if coalesce(key_name,'') !~ '^[A-Z][A-Z0-9_]{2,63}$' or change is null or change not in ('entered','replaced','removed') then raise exception 'toolKeyInvalid' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action,env_names) values (c,auth.uid(),'tool_key_'||change,array[key_name]);
end $$;
revoke all on function public.record_tool_key_change(uuid,text,text) from public,anon,service_role;
grant execute on function public.record_tool_key_change(uuid,text,text) to authenticated;

-- The log row of a tool's key names the key.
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
    when new.action in ('tool_key_entered','tool_key_replaced','tool_key_removed') then jsonb_build_object('keys',to_jsonb(new.env_names))
    when new.action in ('subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed') then jsonb_build_object('provider',new.provider)
    when new.action='provider_switched' then jsonb_build_object('provider',new.provider,'from_name',new.from_name,'to_name',new.to_name)
    when new.action='fallback_model_used' then jsonb_build_object('from_provider',new.from_provider,'from_model',new.from_model,'to_provider',new.to_provider,'to_model',new.to_model)
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;
