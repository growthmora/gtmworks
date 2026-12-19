-- #3736: a Manager pauses, resumes and runs an Agent's curator ("Tidying Skills", the Engine's agent/curator.py) from its
-- Learning tab, as /curator in a chat already allows them (lib/engine-commands.mjs, '/curator':manager('agent')). Until
-- now the tab logged each act through log_engine_setting, which only an Owner may call, so the same person could pause the
-- curator in a chat and not on the tab.
--
-- The curator's three acts are now held changes, as a Skill's switch is (20270415800000): hold_agent_change checks them
-- with check_agent_setting (an active Owner or Manager who sees the Agent) and holds the record; finish_agent_change turns
-- it into its one Company log row (action curator_paused, curator_resumed or curator_run, through log_held_change) once the
-- Engine holds the change, and the worker's pass logs one the Engine never confirmed as unconfirmed. finish_agent_change
-- and log_held_change need no change: log_agent_action names an act it has no word for by its own name. Nothing of the
-- curator is kept here: its state stays the Engine's.
--
-- The previous app version keeps calling log_engine_setting for the curator, as an Owner; it is unchanged.

alter table public.held_agent_changes drop constraint held_agent_changes_act_check;
alter table public.held_agent_changes add constraint held_agent_changes_act_check
 check (act in ('memory_reset','memory_edit','memory_forget','skill_written','skill_enabled','skill_disabled','curator_paused','curator_resumed','curator_run'));

create or replace function public.hold_agent_change(c uuid, agent uuid, act text, skill text, note text, body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare held uuid;
begin
 if act='memory_reset' then perform public.check_memory_reset(c,agent);
 elsif act='memory_edit' then perform public.check_memory_edit(c,agent,note);
 elsif act='memory_forget' then perform public.check_memory_forget(c,agent,note);
 elsif act in ('skill_written','skill_enabled','skill_disabled') then
  perform public.check_skill_write(c,agent,body);
  if skill is null or skill !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'skillInvalid' using errcode='22023'; end if;
 elsif act in ('curator_paused','curator_resumed','curator_run') then perform public.check_agent_setting(c,agent);
 else raise exception 'changeInvalid' using errcode='22023'; end if;
 insert into public.held_agent_changes(company_id,agent_id,agent_name,actor_id,act,skill)
  values(c,agent,(select a.name from public.hermes_agents a where a.id=agent),auth.uid(),act,case when act like 'skill_%' then skill end)
  returning id into held;
 return held;
end $$;
revoke all on function public.hold_agent_change(uuid,uuid,text,text,text,text) from public,anon,service_role;
grant execute on function public.hold_agent_change(uuid,uuid,text,text,text,text) to authenticated;
