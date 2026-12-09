-- #1545: a setting the Engine took is logged once, and a save tried again completes the row a failed write missed. The
-- Engine is written first and the Company log row after, so a row can fail while the Engine keeps the change; the same
-- save again then finds the Engine already holding the value and wrote nothing.
--
-- A save that changes the Engine writes the row it owes to `agent_setting_owed` first, then the row. The row clears the
-- mark in the same call, so a written row leaves nothing behind; a row the database did not take leaves its mark, and the
-- next save of that setting completes it. A save that changes nothing writes none: it only completes a row this table
-- says is owed, for exactly its value. That is how a retry of a failed row and a save that simply found the value already
-- in place are told apart — nothing was owed for the latter.
--
-- The row and its values come from the caller's RPC, and the database checks who the person is and their Role, not that
-- the Engine changed. About and Voice rows keep no text, as they always did; a save's value for them is a digest of what
-- the Engine holds. Archiving keeps Off or the days it archives after; a row completed after a failed write names the
-- value before it only when one was logged, so its `old` may be null. Every value the previous release sends is accepted.

-- One Activity log row a setting save owes: the Engine took the change, and the row was not written. One per setting of
-- one Agent; a later save of the same setting replaces the value it names.
create table public.agent_setting_owed (
 company_id uuid not null references public.companies(id),
 agent_id uuid not null,
 field text,
 setting text,
 value text not null,
 actor_id uuid not null,
 owed_at timestamptz not null default now(),
 check ((field is null)<>(setting is null))
);
create unique index agent_setting_owed_field on public.agent_setting_owed(company_id,agent_id,field) where field is not null;
create unique index agent_setting_owed_setting on public.agent_setting_owed(company_id,agent_id,setting) where setting is not null;
alter table public.agent_setting_owed enable row level security;
revoke all on public.agent_setting_owed from public,anon,authenticated,service_role;

-- The row one save owes, recorded just before it is written: a row the database then refuses is completed by the next
-- save of that setting, and a save that changed nothing reads it back and never invents one.
create function public.mark_agent_setting_row(c uuid, agent uuid, field text, setting text, value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if (field is null)=(setting is null) then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 -- A value that looks like a credential is refused here too, as the row refuses it: the plain value never reaches the
 -- table, so it is not kept while the row it owes cannot be written.
 if value is null or length(value)>10000 or public.secret_like(value) then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field is not null then
  perform public.check_agent_setting(c,agent);
  if field not in ('about','voice','archive') then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
  update public.agent_setting_owed o set value=mark_agent_setting_row.value,actor_id=auth.uid(),owed_at=now()
   where o.company_id=c and o.agent_id=agent and o.field=mark_agent_setting_row.field;
  if not found then
   insert into public.agent_setting_owed(company_id,agent_id,field,value,actor_id)
    values(c,agent,mark_agent_setting_row.field,mark_agent_setting_row.value,auth.uid());
  end if;
 else
  if not public.is_company_owner(c)
   or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
   then raise exception 'settingNotAllowed' using errcode='42501'; end if;
  if setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
  update public.agent_setting_owed o set value=mark_agent_setting_row.value,actor_id=auth.uid(),owed_at=now()
   where o.company_id=c and o.agent_id=agent and o.setting=mark_agent_setting_row.setting;
  if not found then
   insert into public.agent_setting_owed(company_id,agent_id,setting,value,actor_id)
    values(c,agent,mark_agent_setting_row.setting,mark_agent_setting_row.value,auth.uid());
  end if;
 end if;
end $$;
revoke all on function public.mark_agent_setting_row(uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.mark_agent_setting_row(uuid,uuid,text,text,text) to authenticated;

create or replace function public.log_agent_setting(c uuid, agent uuid, field text, old_value text, new_value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.check_agent_setting(c,agent);
 -- A field this version has no words for is never written. About and Voice keep no text: a save's value is a digest of
 -- the value the Engine holds. Archiving keeps Off or the days after, the days before being any number the Engine held
 -- (it takes a fraction), and a completed row may name no value before it.
 if field is null or field not in ('about','voice','archive') then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field in ('about','voice') and (old_value is not null or (new_value is not null and new_value !~ '^[0-9a-f]{64}$'))
  then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field='archive' and (new_value is null or new_value !~ '^(off|[1-9][0-9]{0,5})$'
  or (old_value is not null and old_value !~ '^(off|[0-9]{1,12}(\.[0-9]{1,6})?)$'))
  then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object(
    'agent_name',(select name from public.hermes_agents where id=agent),
    'field',field,'old',old_value,'new',new_value)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 -- The row is in: nothing is owed for this field any more.
 delete from public.agent_setting_owed o where o.company_id=c and o.agent_id=agent and o.field=log_agent_setting.field;
end $$;

create or replace function public.log_engine_setting(c uuid, agent uuid, setting text, old_value jsonb, new_value jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 if setting is null or setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'settingAgentUnknown' using errcode='P0002'; end if;
 if jsonb_typeof(coalesce(old_value,'null'::jsonb)) not in ('null','string','number','boolean')
  or jsonb_typeof(coalesce(new_value,'null'::jsonb)) not in ('null','string','number','boolean')
  then raise exception 'settingInvalid' using errcode='22023'; end if;
 if public.secret_like(coalesce(old_value#>>'{}','')) or public.secret_like(coalesce(new_value#>>'{}',''))
  then raise exception 'settingSecret' using errcode='22023'; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,'AGENT_SETTING_CHANGED',jsonb_build_object('setting',setting,'old',old_value,'new',new_value));
 -- The row is in: nothing is owed for this setting any more.
 delete from public.agent_setting_owed o where o.company_id=c and o.agent_id=agent and o.setting=log_engine_setting.setting;
end $$;

-- What one setting last logged, and the row it still owes: the newest row's `new` (a digest for About and Voice), and the
-- value a save wrote whose row the database did not take. The same check the page's saves pass decides who reads it.
create or replace function public.agent_setting_logged(c uuid, agent uuid, field text, setting text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_agent_setting(c,agent);
 if (field is null)=(setting is null) then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 return jsonb_build_object(
  'logged',(select l.details->'new' from public.company_log l
   where l.company_id=c and l.agent_id=agent and l.action='agent_setting_changed'
    and l.details->>'field' is not distinct from field and l.details->>'setting' is not distinct from setting
   order by l.id desc limit 1),
  'owed',(select o.value from public.agent_setting_owed o
   where o.company_id=c and o.agent_id=agent
    and o.field is not distinct from agent_setting_logged.field and o.setting is not distinct from agent_setting_logged.setting));
end $$;
revoke all on function public.agent_setting_logged(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function public.agent_setting_logged(uuid,uuid,text,text) to authenticated;
