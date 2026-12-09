-- #2020: a wider public.secret_like (#1926, #1994) judges text when it is written new, never text already stored.
-- Text a person wrote before the list grew cannot be pulled out of the Engine by refusing its next act, and a refusal
-- only locks its owner out: a Routine whose title now matches cannot be paused, deleted or renamed, an Engine setting
-- whose old value now matches saves but its row is never written, and an act the plugin journaled before the list grew
-- is refused for good and never recorded. So:
--  - a Routine act on a stored title is allowed, and the title is kept out of the Activity log (a `withheld` mark says
--    one was there); a title written new by a create or a rename is still refused.
--  - an Engine setting whose new value matches is still refused its row; its old value, when it matches, is left out
--    of the row instead.
--  - an act the plugin journaled carries no new text: a Routine title or a setting value that matches is left out of
--    the row, and the act is recorded with who asked and when.
-- A backup restore is unaffected: it writes the database's own files back and never re-checks a row, so a Member note
-- that matches a later list comes back as it was. `save_member_note` still refuses a new matching note.

-- A title already on the Engine is allowed (`stored`): refusing it would not take it out of the Engine, and the log
-- withholds it rather than copying it. A title written new (`stored` false, the default) is refused as before.
drop function if exists public.check_routine_change(uuid,uuid,text,text,text);
create function public.check_routine_change(c uuid, agent uuid, act text, routine text, schedule text, stored boolean default false) returns void
language plpgsql stable security definer set search_path='' as $_$
begin
 if not public.can_manage_company(c) or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('routine_created','routine_changed','routine_paused','routine_resumed','routine_run','routine_deleted','routine_team_chat_on','routine_team_chat_off',
   'routine_text_changed','routine_model_changed','routine_skills_changed')
  or routine is null or length(routine)>200 or (not stored and public.secret_like(routine))
  or (schedule is not null and schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$')
  or ((schedule is null) = (act in ('routine_created','routine_changed')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
end $_$;
revoke all on function public.check_routine_change(uuid,uuid,text,text,text,boolean) from public;
grant execute on function public.check_routine_change(uuid,uuid,text,text,text,boolean) to authenticated;

-- The Routine a row names, or nothing and a `withheld` mark when its title matches: that title is never copied.
drop function if exists public.log_routine_change(uuid,uuid,text,text,text,uuid);
create function public.log_routine_change(c uuid, agent uuid, act text, routine text, schedule text, change uuid, stored boolean default false) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,schedule,stored);
 if change is null then raise exception 'routineInvalid' using errcode='22023'; end if;
 -- Two writes of one change that overlap (a retry sent while the first is still running) wait for each other here, so
 -- the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('routine_change:'||change::text,0));
 if exists(select 1 from public.company_log l where l.company_id=c and l.agent_id=agent and l.action=act and l.details->>'change'=change::text) then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,act,
  jsonb_build_object('routine',case when public.secret_like(routine) then null else routine end,
   'withheld',case when public.secret_like(routine) then true end,'schedule',schedule,'change',change));
end $_$;
revoke all on function public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean) from public;
grant execute on function public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean) to authenticated;

drop function if exists public.log_routine_edit(uuid,uuid,text,text,text,uuid);
create function public.log_routine_edit(c uuid, agent uuid, act text, routine text, value text, change uuid, stored boolean default false) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,null,stored);
 if change is null or act not in ('routine_text_changed','routine_model_changed','routine_skills_changed')
  or (value is not null and (length(value)>1000 or public.secret_like(value)))
  or (act='routine_text_changed' and (value is null or value not in ('name','text','name text')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 -- Two writes of one change that overlap (a retry sent while the first is still running) wait for each other here, so
 -- the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('routine_change:'||change::text,0));
 if exists(select 1 from public.company_log l where l.company_id=c and l.agent_id=agent and l.action=act and l.details->>'change'=change::text) then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,act,
  jsonb_build_object('routine',case when public.secret_like(routine) then null else routine end,
   'withheld',case when public.secret_like(routine) then true end,'new',value,'change',change));
end $_$;
revoke all on function public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean) from public;
grant execute on function public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean) to authenticated;

-- The one key the log writer now keeps for a row whose text was withheld.
create or replace function public.log_agent_event(c uuid, actor uuid, actor_name text, agent uuid, act text, details jsonb) returns void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),coalesce(actor_name,(select name from public.people where id=actor)),
   'agent',agent,public.log_agent_action(act),
   jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'replacement_id',details->'replacement_id','job',details->'job','rule',details->'rule','taught_by',details->'taught_by','asked_for',details->'asked_for','asked_by',details->'asked_by','reason',details->'reason','private',details->'private','teller',details->'teller','skill',details->'skill','setting',details->'setting','old',details->'old','new',details->'new','routine',details->'routine','schedule',details->'schedule','change',details->'change',
    'proposed',details->'proposed','edited',details->'edited','withheld',details->'withheld','withheld_old',details->'withheld_old','withheld_new',details->'withheld_new')),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
$$;

-- A new value that matches is still refused its row; the value before it, when it matches, is left out of the row.
create or replace function public.log_engine_setting(c uuid, agent uuid, setting text, old_value jsonb, new_value jsonb) returns void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 if not public.is_company_owner(c) then raise exception 'settingNotAllowed' using errcode='42501'; end if;
 if setting is null or setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'settingAgentUnknown' using errcode='P0002'; end if;
 if jsonb_typeof(coalesce(old_value,'null'::jsonb)) not in ('null','string','number','boolean')
  or jsonb_typeof(coalesce(new_value,'null'::jsonb)) not in ('null','string','number','boolean')
  then raise exception 'settingInvalid' using errcode='22023'; end if;
 if public.secret_like(coalesce(new_value#>>'{}',''))
  then raise exception 'settingSecret' using errcode='22023'; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,'AGENT_SETTING_CHANGED',
  jsonb_build_object('setting',setting,
   'old',case when public.secret_like(coalesce(old_value#>>'{}','')) then null else old_value end,
   'withheld_old',case when public.secret_like(coalesce(old_value#>>'{}','')) then true end,
   'new',new_value));
 -- The row is in: the mark naming this value — and only it — is no longer owed. A newer save's mark, for another value,
 -- is that save's row to write, so this older row never clears it (#2020 review).
 delete from public.agent_setting_owed o
  where o.company_id=c and o.agent_id=agent and o.setting=log_engine_setting.setting
   and o.value is not distinct from coalesce(new_value#>>'{}','null');
end $_$;

-- An act the plugin journaled already happened, and its Routine's title is already stored: the row is written with the
-- title withheld rather than refused, so who asked and when is never lost.
create or replace function public.record_main_agent_routine(c uuid, act text, actor uuid, agent uuid, routine text, schedule text, acted_at double precision) returns boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'routineInvalid' using errcode='22023'; end if;
 if routine is null or btrim(routine)='' or length(routine)>200
  or schedule is null or schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$'
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_routine:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'routine_created',
   jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),
    'routine',case when public.secret_like(routine) then null else routine end,
    'withheld',case when public.secret_like(routine) then true end,'schedule',schedule,'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $_$;

create or replace function public.record_main_agent_routine_team_chat(c uuid, act text, actor uuid, agent uuid, routine text, acted_at double precision) returns boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'routineInvalid' using errcode='22023'; end if;
 if routine is null or btrim(routine)='' or length(routine)>200
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_routine:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'routine_team_chat_on',
   jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),
    'routine',case when public.secret_like(routine) then null else routine end,
    'withheld',case when public.secret_like(routine) then true end,'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $_$;

-- A journaled setting change happened already; a value that matches now is left out of the row and marked withheld.
create or replace function public.record_main_agent_setting(c uuid, act text, actor uuid, agent uuid, setting text, old_value jsonb, new_value jsonb, field text DEFAULT NULL::text, acted_at double precision DEFAULT NULL::double precision) returns boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if setting is null or setting !~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if field is not null and field <> 'instructions' then raise exception 'settingInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'settingAgentUnknown' using errcode='P0002'; end if;
 if jsonb_typeof(coalesce(old_value,'null'::jsonb)) not in ('null','string','number','boolean')
  or jsonb_typeof(coalesce(new_value,'null'::jsonb)) not in ('null','string','number','boolean')
  then raise exception 'settingInvalid' using errcode='22023'; end if;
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
    'setting',setting,'field',field,
    'old',case when public.secret_like(coalesce(old_value#>>'{}','')) then null else old_value end,
    'withheld_old',case when public.secret_like(coalesce(old_value#>>'{}','')) then true end,
    'new',case when public.secret_like(coalesce(new_value#>>'{}','')) then null else new_value end,
    'withheld_new',case when public.secret_like(coalesce(new_value#>>'{}','')) then true end,
    'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $_$;
