-- #3707: the Routines slice. A Routine may run once, at a moment, as well as on a cron schedule; how it runs beyond its
-- schedule (repeat, how late a missed run may start, catching up, effort, toolsets, where its result and its failures go,
-- the page it watches, the Routines it follows) is one change of its own; and a Routine may be made from one of the
-- Engine's blueprints. gtmworks still keeps no copy of a Routine: each is a field of the Agent's Engine job, and the log
-- keeps who changed which parts, never their values.

-- A one-time run's schedule is its moment in UTC to the second (lib/engine/routines.mjs onceSchedule), checked like a cron
-- expression before the Engine is asked. `routine_options_changed` and `routine_blueprint_used` are an Owner's or a
-- Manager's, as every other change of a Routine.
create or replace function public.check_routine_change(c uuid, agent uuid, act text, routine text, schedule text, stored boolean default false) returns void
language plpgsql stable security definer set search_path='' as $_$
begin
 if not public.can_manage_company(c) or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('routine_created','routine_changed','routine_paused','routine_resumed','routine_run','routine_deleted','routine_team_chat_on','routine_team_chat_off',
   'routine_text_changed','routine_model_changed','routine_skills_changed','routine_options_changed','routine_blueprint_used')
  or routine is null or length(routine)>200 or (not stored and public.secret_like(routine))
  or (schedule is not null and schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$'
   and schedule !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$')
  or ((schedule is null) = (act in ('routine_created','routine_changed')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
end $_$;

-- A change of how a Routine runs keeps the names of the parts it changed, in the order gtmworks writes them
-- (lib/agent-routines.mjs optionParts), and nothing of their values.
create or replace function public.log_routine_edit(c uuid, agent uuid, act text, routine text, value text, change uuid, stored boolean default false, routine_id text default null) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,null,stored);
 if change is null or act not in ('routine_text_changed','routine_model_changed','routine_skills_changed','routine_options_changed')
  or (value is not null and (length(value)>1000 or public.secret_like(value)))
  or (act='routine_text_changed' and (value is null or value not in ('name','text','name text')))
  or (act='routine_options_changed' and (value is null
   or value !~ '^(repeat|grace|catch_up|effort|toolsets|also_to|failures_to|watch|after)( (repeat|grace|catch_up|effort|toolsets|also_to|failures_to|watch|after))*$'))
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
