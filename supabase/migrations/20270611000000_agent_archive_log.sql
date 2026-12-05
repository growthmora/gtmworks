-- #1470: an Agent's stale Conversations archived after N days is the Engine's own sweep, two keys of the Agent's own
-- profile (sessions.auto_archive and sessions.auto_archive_days), written by a Manager and up from the Agent's page and
-- kept by the Engine alone. gtmworks keeps who changed it: log_agent_setting takes the field `archive`, with its value
-- before and after as one short word, `off` or the days it archives after: whole days after, and before any number the
-- Engine held (it takes a fraction). Every other field still keeps no value.
--
-- Only adds (ADR 0023): the fields and values the previous release sends are accepted exactly as before.
create or replace function public.log_agent_setting(c uuid, agent uuid, field text, old_value text, new_value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.check_agent_setting(c,agent);
 -- A field this version has no words for is never written, and a row this page writes keeps no text: the field alone,
 -- except the archive setting, whose two values are off or its days.
 if field is null or field not in ('about','voice','archive') then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field<>'archive' and (old_value is not null or new_value is not null) then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field='archive' and (old_value is null or new_value is null or old_value !~ '^(off|[0-9]{1,12}(\.[0-9]{1,6})?)$' or new_value !~ '^(off|[1-9][0-9]{0,5})$')
  then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object(
    'agent_name',(select name from public.hermes_agents where id=agent),
    'field',field,'old',old_value,'new',new_value)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $$;
