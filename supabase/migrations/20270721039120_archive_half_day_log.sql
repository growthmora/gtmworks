-- #3912: the Company's auto-archive control and the Agent's control offer 12 hours, which the Engine holds as
-- sessions.auto_archive_days = 0.5. The Activity log's existing `archive` row keeps that value as 0.5 beside Off and the
-- whole days. Only the accepted new value widens; every other field and rule is unchanged.
create or replace function public.log_agent_setting(c uuid, agent uuid, field text, old_value text, new_value text) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.check_agent_setting(c,agent);
 -- A field this version has no words for is never written. About and Voice keep no text: a save's value is a digest of
 -- the value the Engine holds. Archiving keeps Off or the days after, the days before being any number the Engine held
 -- (it takes a fraction), and a completed row may name no value before it. #3912 allows the half day (12 hours).
 if field is null or field not in ('about','voice','archive') then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field in ('about','voice') and (old_value is not null or (new_value is not null and new_value !~ '^[0-9a-f]{64}$'))
  then raise exception 'agentSettingInvalid' using errcode='22023'; end if;
 if field='archive' and (new_value is null or (new_value !~ '^(off|[1-9][0-9]{0,5})$' and new_value <> '0.5')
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
revoke all on function public.log_agent_setting(uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.log_agent_setting(uuid,uuid,text,text,text) to authenticated;
