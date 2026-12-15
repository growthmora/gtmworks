-- #3402: an App's or a Skill-hub line about one Agent names that Agent in the row's agent_id, so the Activity log's read
-- rule (company_log_read: can_see_agent(company_id, agent_id)) hides it from a Member that Agent is hidden from.
--
-- log_company_change() wrote the Agent of an App's add, turn-off and key change (app_connected, app_disconnected,
-- app_keys_replaced) and of a Skill-hub install for one Agent (skill_hub_*) only as details.agent_name, with agent_id
-- empty; an empty agent_id passes can_see_agent for every Member, so a Contributor or a Viewer read "Karim stopped
-- Weekly Wins using “client-kb2”" about an Agent kept from them. The trigger now copies company_audit.agent_id to the
-- row (null for a Company-wide line, which every Member reads as before), and the rows already written take theirs from
-- the company_audit row they were made from. Every company_audit row that names an Agent is about that one Agent (today
-- the App and Skill-hub lines alone write one), so every such line follows the Agent's visibility. The name stays in details: it is the Agent's name at the time.
create or replace function public.log_company_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),(select name from public.people where id=new.actor_id),
   'company',new.agent_id,new.action,case when new.action='agent_level_changed' then jsonb_build_object('old_level',new.old_level,'new_level',new.new_level)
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
revoke all on function public.log_company_change() from public,anon,authenticated,service_role;

-- The rows already written: each takes the Agent of the company_audit row it was made from. The log is append-only for
-- everyone (company_log_append_only), so its guard is off for this one update only.
alter table public.company_log disable trigger company_log_append_only;
update public.company_log l set agent_id=a.agent_id
 from public.company_audit a
 where l.source='company_audit' and l.source_id=a.id and l.company_id=a.company_id
  and l.agent_id is null and a.agent_id is not null;
alter table public.company_log enable trigger company_log_append_only;
