-- #3384: a Routine's Activity log row keeps the Engine's own id beside its title, so the line opens the Routine it
-- names: one renamed since reads by the same id, and one the Engine no longer holds is plainly gone. gtmworks still
-- keeps no copy of the Routine: the id names a job of the Agent's Engine profile, and the log's read asks the Engine
-- which ids it holds.

-- A Routine whose title matches what public.secret_like refuses is still logged with its title withheld (#2020); its id
-- is no text and is kept, so the line can still name it.
drop function if exists public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean);
create function public.log_routine_change(c uuid, agent uuid, act text, routine text, schedule text, change uuid, stored boolean default false, routine_id text default null) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,schedule,stored);
 if change is null then raise exception 'routineInvalid' using errcode='22023'; end if;
 if routine_id is not null and routine_id !~ '^[0-9a-f]{6,64}$' then raise exception 'routineInvalid' using errcode='22023'; end if;
 -- Two writes of one change that overlap (a retry sent while the first is still running) wait for each other here, so
 -- the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('routine_change:'||change::text,0));
 if exists(select 1 from public.company_log l where l.company_id=c and l.agent_id=agent and l.action=act and l.details->>'change'=change::text) then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,act,
  jsonb_build_object('routine',case when public.secret_like(routine) then null else routine end,
   'withheld',case when public.secret_like(routine) then true end,'schedule',schedule,'change',change,'routine_id',routine_id));
end $_$;
revoke all on function public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean,text) from public,anon,service_role;
grant execute on function public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean,text) to authenticated;

drop function if exists public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean);
create function public.log_routine_edit(c uuid, agent uuid, act text, routine text, value text, change uuid, stored boolean default false, routine_id text default null) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,null,stored);
 if change is null or act not in ('routine_text_changed','routine_model_changed','routine_skills_changed')
  or (value is not null and (length(value)>1000 or public.secret_like(value)))
  or (act='routine_text_changed' and (value is null or value not in ('name','text','name text')))
  or (routine_id is not null and routine_id !~ '^[0-9a-f]{6,64}$')
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 -- Two writes of one change that overlap (a retry sent while the first is still running) wait for each other here, so
 -- the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('routine_change:'||change::text,0));
 if exists(select 1 from public.company_log l where l.company_id=c and l.agent_id=agent and l.action=act and l.details->>'change'=change::text) then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,act,
  jsonb_build_object('routine',case when public.secret_like(routine) then null else routine end,
   'withheld',case when public.secret_like(routine) then true end,'new',value,'change',change,'routine_id',routine_id));
end $_$;
revoke all on function public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text) from public,anon,service_role;
grant execute on function public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text) to authenticated;

-- The one key the log writer keeps for a row whose text was withheld (#2020), and the Routine's own id (#3384).
create or replace function public.log_agent_event(c uuid, actor uuid, actor_name text, agent uuid, act text, details jsonb) returns void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),coalesce(actor_name,(select name from public.people where id=actor)),
   'agent',agent,public.log_agent_action(act),
   jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'replacement_id',details->'replacement_id','job',details->'job','rule',details->'rule','taught_by',details->'taught_by','asked_for',details->'asked_for','asked_by',details->'asked_by','reason',details->'reason','private',details->'private','teller',details->'teller','skill',details->'skill','setting',details->'setting','old',details->'old','new',details->'new','routine',details->'routine','schedule',details->'schedule','change',details->'change','routine_id',details->'routine_id',
    'proposed',details->'proposed','edited',details->'edited','withheld',details->'withheld','withheld_old',details->'withheld_old','withheld_new',details->'withheld_new')),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
$$;
