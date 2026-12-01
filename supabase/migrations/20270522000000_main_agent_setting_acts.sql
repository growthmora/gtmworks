-- #1134 (spec #1124): the main Agent changes another Agent's setting for an Administrator, and its act is in the Activity
-- log with that Administrator's name. The plugin inside the Engine records the act (lib/engine/gtmworks-plugin/acts.py)
-- and gtmworks reads it and asks for the one row here (lib/agent-acts.mjs). The row is the existing agent_setting_changed
-- the settings screens write, with the Administrator as the actor, so the log and a settings page never disagree.
--
-- This step only adds: a function and its grant. No table, column or row changes, and the previous release never calls it.

-- One act of the main Agent's team tools, written once however often the plugin's record is read. `act` is the plugin's
-- own id for it; the same id writes nothing a second time. The actor is the Administrator whose marked session asked:
-- with `acted_at`, the role they held then, so a change that really happened is logged after they stop being an Owner;
-- without it, an active Owner now. A value that looks like a credential is refused, as log_engine_setting refuses one,
-- and an instruction's text is never kept here.
create function public.record_main_agent_setting(c uuid, act text, actor uuid, agent uuid, setting text,
  old_value jsonb, new_value jsonb, field text default null, acted_at double precision default null) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if setting is null or setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if field is not null and field <> 'instructions' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'settingAgentUnknown' using errcode='P0002'; end if;
 if jsonb_typeof(coalesce(old_value,'null'::jsonb)) not in ('null','string','number','boolean')
  or jsonb_typeof(coalesce(new_value,'null'::jsonb)) not in ('null','string','number','boolean')
  then raise exception 'settingInvalid' using errcode='22023'; end if;
 if public.secret_like(coalesce(old_value#>>'{}','')) or public.secret_like(coalesce(new_value#>>'{}',''))
  then raise exception 'settingSecret' using errcode='22023'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: the lock makes the check and the insert one
 -- decision, so the second caller answers false instead of writing the row twice.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_setting:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 -- The Administrator whose marked session asked. With the act's time, the role they held then counts, so a change that
 -- really happened is logged even after they stopped being an Owner; without it (an older caller), an active Owner now.
 if actor is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=actor)
  then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 if acted_at is null then
  if not exists(select 1 from public.members m
    where m.company_id=c and m.person_id=actor and m.role='owner' and m.removed_at is null)
   then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 else
  if coalesce(
    (select coalesce(a.after_data->>'role',a.before_data->>'role') from public.member_audit a
      where a.company_id=c and a.person_id=actor and a.created_at <= to_timestamp(acted_at)
      order by a.created_at desc, a.id desc limit 1),
    (select m.role::text from public.members m where m.company_id=c and m.person_id=actor)
  ) <> 'owner'
   or exists(select 1 from public.members m where m.company_id=c and m.person_id=actor
     and m.removed_at is not null and m.removed_at <= to_timestamp(acted_at))
   then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),
    'setting',setting,'field',field,'old',old_value,'new',new_value,'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text,double precision) to service_role;

-- The lookup each read of an act makes, and the slow pass's once per act, without scanning the Company's whole log.
create index company_log_agent_act on public.company_log (company_id, (details->>'act'))
 where source='hermes_agent_audit' and details ? 'act';
