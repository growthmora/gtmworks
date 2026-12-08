-- #1545: a setting the Engine took is logged once, and a save tried again completes the row a failed write missed. The
-- Engine is written first and the Company log row after, so a row can fail while the Engine keeps the change; the same
-- save again then finds the Engine already holding the value and wrote nothing. agent_setting_logged reads the newest
-- value logged for one Agent setting, which is what the save compares with the value the Engine holds now: no row, or
-- another value, writes the row; the same value after a save that changed nothing writes none. The save decides, because
-- only it knows whether the Engine took the change (a value written back after an unlogged change elsewhere is a change
-- whose newest logged value happens to match, and it is still one more row); the database only checks who the person is
-- and their Role, as it always did.
--
-- About and Voice rows keep no text, as they always did; a save's value for them is a digest of what the Engine holds, so
-- a save tried again is known without keeping the words. Archiving keeps Off or the days it archives after; a row
-- completed after a failed write names the value before it only when one was logged, so its `old` may be null. Every
-- value the previous release sends is still accepted.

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
