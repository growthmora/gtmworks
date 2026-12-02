-- #1157 (spec #1050, ADR 0038): an Administrator makes a Business line. The line itself is the Company's shared Skills in
-- its Engine (lib/business-lines.mjs), never a row here (ADR 0033): the database checks who may make one and the text it
-- is given, and keeps the Activity log's row naming the line made. The line's slug, made once from its first name, is kept
-- on the log row beside the name, as the Engine's tenant of the line's Cards.
--
-- This step only adds: a column, an action, two functions and their grants. The previous release writes none of them.
alter table public.company_audit add column line_slug text;
alter table public.company_audit add constraint company_audit_line_slug check (
 (line_slug is null and action <> 'business_line_made')
 or (line_slug is not null and action = 'business_line_made' and line_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and line_slug <> 'none' and char_length(line_slug) <= 40));
alter table public.company_audit drop constraint company_audit_action_check;
alter table public.company_audit add constraint company_audit_action_check check (action in ('company_renamed','agent_level_changed','company_knowledge_changed','app_connected','app_disconnected','app_keys_replaced','subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed','provider_switched','fallback_model_used','tool_key_entered','tool_key_replaced','tool_key_removed','business_line_made'));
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
 or (action='provider_switched' and actor_id is null and switch_id is not null and from_account is not null and to_account is not null and from_name is not null and to_name is not null
  and provider in ('openai-codex','anthropic') and switch_id ~ '^[0-9a-f]{32}$' and from_account ~ '^[A-Za-z0-9_-]{1,64}$' and to_account ~ '^[A-Za-z0-9_-]{1,64}$' and from_account<>to_account
  and from_name=btrim(from_name) and char_length(from_name) between 1 and 80 and from_name !~ '[[:cntrl:]]'
  and to_name=btrim(to_name) and char_length(to_name) between 1 and 80 and to_name !~ '[[:cntrl:]]')
 or (action='fallback_model_used' and actor_id is null and run_id is not null and from_provider is not null and from_model is not null and to_provider is not null and to_model is not null
  and run_id ~ '^[\w.:-]{1,200}$' and from_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$' and to_provider ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
  and from_model ~ '^[^\s[:cntrl:]]{1,200}$' and to_model ~ '^[^\s[:cntrl:]]{1,200}$' and (from_provider,from_model) is distinct from (to_provider,to_model)));

-- A line's name and short description as an active Owner (Administrator) gives them, answered trimmed: each one line of
-- 1 to 40 and 1 to 160 characters, and neither like a credential, since every Agent of the Company reads them.
create function public.check_business_line(c uuid, name text, description text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare
 named text:=btrim(coalesce(check_business_line.name,''),E' \t\r\n');
 described text:=btrim(coalesce(check_business_line.description,''),E' \t\r\n');
begin
 if not public.is_company_owner(c) then raise exception 'businessLineNotAllowed' using errcode='42501'; end if;
 if named='' or described='' then raise exception 'businessLineEmpty' using errcode='22023'; end if;
 if char_length(named)>40 or char_length(described)>160 then raise exception 'businessLineTooLong' using errcode='22023'; end if;
 if named ~ '[[:cntrl:]]' or described ~ '[[:cntrl:]]' then raise exception 'businessLineInvalid' using errcode='22023'; end if;
 if public.secret_like(named) or public.secret_like(described) then raise exception 'businessLineSecret' using errcode='22023'; end if;
 return jsonb_build_object('name',named,'description',described);
end $$;
revoke all on function public.check_business_line(uuid,text,text) from public,anon,service_role;
grant execute on function public.check_business_line(uuid,text,text) to authenticated;

-- The line made, once the Engine holds it: one row of the Company's log under the Administrator's name.
create function public.log_business_line(c uuid, slug text, name text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'businessLineNotAllowed' using errcode='42501'; end if;
 if slug is null or slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or slug='none' or char_length(slug)>40
  or name is null or name<>btrim(name) or char_length(name) not between 1 and 40 or name ~ '[[:cntrl:]]'
  then raise exception 'businessLineInvalid' using errcode='22023'; end if;
 insert into public.company_audit(company_id,actor_id,action,line_slug,new_name) values (c,auth.uid(),'business_line_made',slug,log_business_line.name);
end $$;
revoke all on function public.log_business_line(uuid,text,text) from public,anon,service_role;
grant execute on function public.log_business_line(uuid,text,text) to authenticated;

-- The log row of a line made names its slug and its name.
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
    when new.action='business_line_made' then jsonb_build_object('slug',new.line_slug,'name',new.new_name)
    when new.action in ('subscription_connected','subscription_disconnected','provider_key_set','provider_key_removed') then jsonb_build_object('provider',new.provider)
    when new.action='provider_switched' then jsonb_build_object('provider',new.provider,'from_name',new.from_name,'to_name',new.to_name)
    when new.action='fallback_model_used' then jsonb_build_object('from_provider',new.from_provider,'from_model',new.from_model,'to_provider',new.to_provider,'to_model',new.to_model)
    else jsonb_build_object('old_name',new.old_name,'new_name',new.new_name) end,'company_audit',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;
