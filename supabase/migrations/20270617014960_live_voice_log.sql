-- #1496: an Administrator turns live voice conversations with GPT-Live on or off for the Company, on Settings → Voice.
-- GPT-Live is billed by the minute on the Company's own OpenAI key, so each switch is one row of the Activity log under
-- the Administrator's name. The switch itself is Hermes's own `voice.voice_chat_mode` in every profile of the Company,
-- never a row here (ADR 0033): gtmworks keeps only who switched it, and when.
--
-- This step only adds: two actions, one function and its grants. The previous release writes none of them.
alter table public.company_audit drop constraint company_audit_action_check;
alter table public.company_audit add constraint company_audit_action_check check (action in ('company_renamed','agent_level_changed','company_knowledge_changed','app_connected','app_disconnected','app_keys_replaced','subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed','provider_switched','fallback_model_used','tool_key_entered','tool_key_replaced','tool_key_removed','business_line_made','business_line_edited','business_line_removed','skill_hub_installed','skill_hub_updated','skill_hub_removed','live_voice_on','live_voice_off'));
alter table public.company_audit drop constraint company_audit_values;
alter table public.company_audit add constraint company_audit_values check (
 (action='company_renamed' and old_name is not null and new_name is not null)
 or (action='agent_level_changed' and old_level between 1 and 3 and new_level between 1 and 3)
 or (action='company_knowledge_changed' and knowledge_part is not null and knowledge_cleared is not null)
 or (action in ('app_connected','app_disconnected','app_keys_replaced') and app is not null)
 or (action in ('subscription_connected','subscription_disconnected') and provider in ('openai-codex','anthropic'))
 or (action in ('provider_key_set','provider_key_removed') and provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$')
 or (action in ('tool_key_entered','tool_key_replaced','tool_key_removed') and cardinality(env_names)=1)
 or (action='business_line_made' and new_name is not null and line_slug is not null)
 or (action='business_line_edited' and old_name is not null and new_name is not null and line_slug is not null)
 or (action='business_line_removed' and old_name is not null and line_slug is not null)
 or (action='provider_switched' and actor_id is null and switch_id is not null and from_account is not null and to_account is not null and from_name is not null and to_name is not null
  and provider in ('openai-codex','anthropic') and switch_id ~ '^[0-9a-f]{32}$' and from_account ~ '^[A-Za-z0-9_-]{1,64}$' and to_account ~ '^[A-Za-z0-9_-]{1,64}$' and from_account<>to_account
  and from_name=btrim(from_name) and char_length(from_name) between 1 and 80 and from_name !~ '[[:cntrl:]]'
  and to_name=btrim(to_name) and char_length(to_name) between 1 and 80 and to_name !~ '[[:cntrl:]]')
 or (action='fallback_model_used' and actor_id is null and run_id is not null and from_provider is not null and from_model is not null and to_provider is not null and to_model is not null
  and run_id ~ '^[\w.:-]{1,200}$' and from_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$' and to_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
  and from_model ~ '^[^\s[:cntrl:]]{1,200}$' and to_model ~ '^[^\s[:cntrl:]]{1,200}$' and (from_provider,from_model) is distinct from (to_provider,to_model))
 or (action in ('skill_hub_installed','skill_hub_updated','skill_hub_removed') and skill is not null)
 or (action in ('live_voice_on','live_voice_off')));

-- The switch, once the Engine holds it: one row under the Administrator's name, on or off.
create function public.log_live_voice(c uuid, switched_on boolean) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'liveVoiceNotAllowed' using errcode='42501'; end if;
 if switched_on is null then raise exception 'liveVoiceInvalid' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action) values (c,auth.uid(),case when switched_on then 'live_voice_on' else 'live_voice_off' end);
end $$;
revoke all on function public.log_live_voice(uuid,boolean) from public,anon,service_role;
grant execute on function public.log_live_voice(uuid,boolean) to authenticated;

-- The log row of the switch says only that it was switched, and which way, by its action.
create or replace function public.log_company_change() RETURNS trigger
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
    when new.action='business_line_made' then jsonb_build_object('slug',new.line_slug,'name',new.new_name)
    when new.action='business_line_edited' then jsonb_build_object('slug',new.line_slug,'old_name',new.old_name,'name',new.new_name)
    when new.action='business_line_removed' then jsonb_build_object('slug',new.line_slug,'name',new.old_name)
    when new.action in ('skill_hub_installed','skill_hub_updated','skill_hub_removed') then jsonb_build_object('skill',new.skill)
     ||case when new.agent_id is null then jsonb_build_object('for','company') else jsonb_strip_nulls(jsonb_build_object('for','agent','agent_name',(select a.name from public.hermes_agents a where a.id=new.agent_id))) end
    when new.action in ('live_voice_on','live_voice_off') then '{}'::jsonb
    when new.action in ('subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed') then jsonb_build_object('provider',new.provider)
    when new.action='provider_switched' then jsonb_build_object('provider',new.provider,'from_name',new.from_name,'to_name',new.to_name)
    when new.action='fallback_model_used' then jsonb_build_object('from_provider',new.from_provider,'from_model',new.from_model,'to_provider',new.to_provider,'to_model',new.to_model)
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;
