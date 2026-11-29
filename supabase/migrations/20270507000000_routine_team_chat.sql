-- #1029 (spec #1017): a Routine's switch "send the result to the team chat" is the Engine's own delivery setting on the
-- job, read back from the job; gtmworks keeps nothing of it and nothing of a result. Who may turn it, and the log of each
-- turn, stay here as for every Routine change: check_routine_change now also takes the two acts of the switch, each
-- naming the Routine and no schedule, so log_routine_change writes them as it writes the others.
--
-- Only adds (ADR 0023): the six acts the previous release sends are accepted exactly as before.
create or replace function public.check_routine_change(c uuid, agent uuid, act text, routine text, schedule text) returns void
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_manage_company(c) or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('routine_created','routine_changed','routine_paused','routine_resumed','routine_run','routine_deleted','routine_team_chat_on','routine_team_chat_off')
  or routine is null or length(routine)>200 or public.secret_like(routine)
  or (schedule is not null and schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$')
  or ((schedule is null) = (act in ('routine_created','routine_changed')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
end $$;
revoke all on function public.check_routine_change(uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.check_routine_change(uuid,uuid,text,text,text) to authenticated;
