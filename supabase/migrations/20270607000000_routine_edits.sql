-- #1258 (spec #1126, vault decisions 0099 and 0101): a Routine's text and name, its own model and its own Skills are
-- fields of the Engine's own job, written through the Engine driver and read back; gtmworks keeps none of them and adds no
-- table. Who may change them, and the log of each change, stay here as for every Routine change: check_routine_change now
-- also takes the three acts of these changes, each naming the Routine and no schedule, and log_routine_edit writes each as
-- one row of the Company log naming who, the Routine and what changed (`new`: the parts of the text changed, the model,
-- or the Skills; none when the Routine is put back on the Agent's own).
--
-- Only adds (ADR 0023): the eight acts the previous release sends are accepted exactly as before.
create or replace function public.check_routine_change(c uuid, agent uuid, act text, routine text, schedule text) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_manage_company(c) or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('routine_created','routine_changed','routine_paused','routine_resumed','routine_run','routine_deleted','routine_team_chat_on','routine_team_chat_off',
   'routine_text_changed','routine_model_changed','routine_skills_changed')
  or routine is null or length(routine)>200 or public.secret_like(routine)
  or (schedule is not null and schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$')
  or ((schedule is null) = (act in ('routine_created','routine_changed')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
end $$;
revoke all on function public.check_routine_change(uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.check_routine_change(uuid,uuid,text,text,text) to authenticated;

create or replace function public.log_routine_edit(c uuid, agent uuid, act text, routine text, value text, change uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.check_routine_change(c,agent,act,routine,null);
 if change is null or act not in ('routine_text_changed','routine_model_changed','routine_skills_changed')
  or (value is not null and (length(value)>1000 or public.secret_like(value)))
  or (act='routine_text_changed' and (value is null or value not in ('name','text','name text')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 -- Two writes of one change that overlap (a retry sent while the first is still running) wait for each other here, so
 -- the second sees the first's row.
 perform pg_advisory_xact_lock(hashtextextended('routine_change:'||change::text,0));
 if exists(select 1 from public.company_log l where l.company_id=c and l.agent_id=agent and l.action=act and l.details->>'change'=change::text) then return; end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,act,jsonb_build_object('routine',routine,'new',value,'change',change));
end $$;
revoke all on function public.log_routine_edit(uuid,uuid,text,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_routine_edit(uuid,uuid,text,text,text,uuid) to authenticated;
