-- #1545: a setting the Engine took is logged once, and a save tried again completes the row a failed write missed. The
-- Engine is written first and the Company log row after, so a row can fail while the Engine keeps the change; the same
-- save again then finds the Engine already holding the value and wrote nothing. Each of the two log functions now keeps
-- the newest row for the setting as its mark: a write whose value is already the newest logged one returns without a
-- second row, so a change is one row however often the save is tried. A write that overlaps another for the same setting
-- waits for it here, so the second sees the first's row.
--
-- About and Voice rows keep no text, as they always did; a save's value for them is a digest of what the Engine holds, so
-- a save tried again is known without keeping the words. Archiving keeps Off or the days it archives after; a row
-- completed after a failed write names the value before it only when one was logged, so its `old` may be null. Every
-- value the previous release sends is still accepted.
--
-- agent_setting_logged reads the newest mark, which lets a save tell a row it still has to complete from one already
-- written, and name the value before a completed row. A Member who sees the Agent reads it, as the Agent's page shows
-- what it holds; only an Owner writes an Engine setting row and only a Manager and up a page field, as before.

create or replace function public.log_agent_setting(c uuid, agent uuid, field text, old_value text, new_value text) returns void
language plpgsql security definer set search_path='' as $$
declare logged text;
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
 -- One change is one row: a write tried again after an answer was lost finds its value already the newest row, and two
 -- writes that overlap wait for each other here, so the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('agent_setting:'||c::text||':'||agent::text||':'||field,0));
 select l.details->>'new' into logged from public.company_log l
  where l.company_id=c and l.agent_id=agent and l.action='agent_setting_changed' and l.details->>'field'=field
  order by l.id desc limit 1;
 if new_value is not null and logged=new_value then return; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object(
    'agent_name',(select name from public.hermes_agents where id=agent),
    'field',field,'old',old_value,'new',new_value)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $$;

create or replace function public.log_engine_setting(c uuid, agent uuid, setting text, old_value jsonb, new_value jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare logged text;
begin
 if not public.is_company_owner(c) then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 if setting is null or setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'settingAgentUnknown' using errcode='P0002'; end if;
 if jsonb_typeof(coalesce(old_value,'null'::jsonb)) not in ('null','string','number','boolean')
  or jsonb_typeof(coalesce(new_value,'null'::jsonb)) not in ('null','string','number','boolean')
  then raise exception 'settingInvalid' using errcode='22023'; end if;
 if public.secret_like(coalesce(old_value#>>'{}','')) or public.secret_like(coalesce(new_value#>>'{}',''))
  then raise exception 'settingSecret' using errcode='22023'; end if;
 -- One change is one row, as log_agent_setting keeps it: a write tried again after an answer was lost writes nothing.
 perform pg_advisory_xact_lock(hashtextextended('agent_setting:'||c::text||':'||agent::text||':'||setting,0));
 select l.details->>'new' into logged from public.company_log l
  where l.company_id=c and l.agent_id=agent and l.action='agent_setting_changed' and l.details->>'setting'=setting
  order by l.id desc limit 1;
 if new_value is not null and logged=new_value#>>'{}' then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,'AGENT_SETTING_CHANGED',jsonb_build_object('setting',setting,'old',old_value,'new',new_value));
end $$;

-- The value one setting last logged, as the mark a save compares with what the Engine holds now: the newest row's `new`
-- (a digest for About and Voice), or null when nothing was logged. The same check the page's saves pass decides who
-- reads it, so only a person who may change a setting of that Agent asks.
create function public.agent_setting_logged(c uuid, agent uuid, field text, setting text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_agent_setting(c,agent);
 if (field is null)=(setting is null) then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 return (select l.details->'new' from public.company_log l
  where l.company_id=c and l.agent_id=agent and l.action='agent_setting_changed'
   and l.details->>'field' is not distinct from field and l.details->>'setting' is not distinct from setting
  order by l.id desc limit 1);
end $$;
revoke all on function public.agent_setting_logged(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function public.agent_setting_logged(uuid,uuid,text,text) to authenticated;
