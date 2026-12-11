-- #2162: a board made, renamed, deleted, exported or imported by an Administrator or a Manager is one row of the
-- Activity log under their name. A board is the Engine's, so gtmworks keeps only this: who did what, to which board
-- (its slug) and under which name, never the board itself.
alter table public.company_audit add column board_slug text;

alter table public.company_audit drop constraint company_audit_action_check;
alter table public.company_audit add constraint company_audit_action_check check (action = any (array[
 'company_renamed','agent_level_changed','company_knowledge_changed','app_connected','app_disconnected','app_keys_replaced',
 'subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed','provider_switched',
 'fallback_model_used','tool_key_entered','tool_key_replaced','tool_key_removed','business_line_made','business_line_edited',
 'business_line_removed','skill_hub_installed','skill_hub_updated','skill_hub_removed','live_voice_on','live_voice_off',
 'board_made','board_renamed','board_deleted','board_exported','board_imported']));

alter table public.company_audit drop constraint company_audit_values;
alter table public.company_audit add constraint company_audit_values check (
 (action = 'company_renamed' and old_name is not null and new_name is not null)
 or (action = 'agent_level_changed' and old_level >= 1 and old_level <= 3 and new_level >= 1 and new_level <= 3)
 or (action = 'company_knowledge_changed' and knowledge_part is not null and knowledge_cleared is not null)
 or (action = any (array['app_connected','app_disconnected','app_keys_replaced']) and app is not null)
 or (action = any (array['subscription_connected','subscription_disconnected']) and provider = any (array['openai-codex','anthropic']))
 or (action = any (array['provider_key_set','provider_key_removed']) and provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$')
 or (action = any (array['tool_key_entered','tool_key_replaced','tool_key_removed']) and cardinality(env_names) = 1)
 or (action = 'business_line_made' and new_name is not null and line_slug is not null)
 or (action = 'business_line_edited' and old_name is not null and new_name is not null and line_slug is not null)
 or (action = 'business_line_removed' and old_name is not null and line_slug is not null)
 or (action = 'provider_switched' and actor_id is null and switch_id is not null and from_account is not null and to_account is not null
  and from_name is not null and to_name is not null and provider = any (array['openai-codex','anthropic'])
  and switch_id ~ '^[0-9a-f]{32}$' and from_account ~ '^[A-Za-z0-9_-]{1,64}$' and to_account ~ '^[A-Za-z0-9_-]{1,64}$'
  and from_account <> to_account and from_name = btrim(from_name) and char_length(from_name) between 1 and 80
  and from_name !~ '[[:cntrl:]]' and to_name = btrim(to_name) and char_length(to_name) between 1 and 80 and to_name !~ '[[:cntrl:]]')
 or (action = 'fallback_model_used' and actor_id is null and run_id is not null and from_provider is not null and from_model is not null
  and to_provider is not null and to_model is not null and run_id ~ '^[\w.:-]{1,200}$'
  and from_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$' and to_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
  and from_model ~ '^[^\s[:cntrl:]]{1,200}$' and to_model ~ '^[^\s[:cntrl:]]{1,200}$'
  and (from_provider is distinct from to_provider or from_model is distinct from to_model))
 or (action = any (array['skill_hub_installed','skill_hub_updated','skill_hub_removed']) and skill is not null)
 or (action = any (array['live_voice_on','live_voice_off']))
 or (action = 'board_renamed' and board_slug is not null and old_name is not null and new_name is not null and old_name <> new_name)
 or (action = any (array['board_made','board_deleted','board_exported','board_imported']) and board_slug is not null and new_name is not null)
);

alter table public.company_audit add constraint company_audit_board_slug check (
 case when action = any (array['board_made','board_renamed','board_deleted','board_exported','board_imported'])
  then board_slug is not null and board_slug ~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  else board_slug is null end);

create or replace function public.log_company_change() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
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
    when new.action like 'board\_%' then jsonb_strip_nulls(jsonb_build_object('slug',new.board_slug,'name',new.new_name,'old_name',new.old_name))
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;

alter function public.log_company_change() owner to postgres;

-- A board act by an Administrator or a Manager, under their name: the board's slug, its name now, and for a rename the
-- name it had. The trigger turns the row into the Activity log line; a person of any other Role is refused by the
-- database, as the route refuses them before the Engine is asked.
create or replace function public.log_board_act(c uuid, act text, slug text, name text, old_name text default null) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
 if not public.can_manage_company(c) then raise exception 'boardActNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('board_made','board_renamed','board_deleted','board_exported','board_imported')
  or slug is null or slug !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or name is null or name <> btrim(name) or char_length(name) not between 1 and 80 or name ~ '[[:cntrl:]]'
  or act = 'board_renamed' and (old_name is null or old_name <> btrim(old_name) or char_length(old_name) not between 1 and 80
   or old_name ~ '[[:cntrl:]]' or old_name = name)
  or act <> 'board_renamed' and old_name is not null
  then raise exception 'boardActInvalid' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action,board_slug,new_name,old_name)
  values (c,auth.uid(),act,slug,log_board_act.name,log_board_act.old_name);
end $$;

alter function public.log_board_act(c uuid, act text, slug text, name text, old_name text) owner to postgres;

revoke all on function public.log_board_act(c uuid, act text, slug text, name text, old_name text) from public;
grant all on function public.log_board_act(c uuid, act text, slug text, name text, old_name text) to authenticated;
