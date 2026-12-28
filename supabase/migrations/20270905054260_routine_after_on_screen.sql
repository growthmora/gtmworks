-- #5426: an Administrator chooses in a Routine's settings which other Agents' Routines it starts after (ADR 0099), as they could ask
-- the main Agent since #5424. The choice stays in the Engine; the Activity log's row is the one that says it was set or removed
-- (`routine_after_set`, `routine_after_removed`), and names no source, as its readers may not see every Agent.
--
-- `check_routine_change` is asked before the Engine is and again as the row is written: it knows the two acts now, and
-- answers them to an Administrator alone. This step only replaces a function's body (ADR 0023): the previous release never names
-- them, and every other act is answered as before. No table, column or row of anyone's is dropped.
create or replace function public.check_routine_change(c uuid, agent uuid, act text, routine text, schedule text, stored boolean default false) returns void
 language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_manage_company(c) or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  or (act in ('routine_after_set','routine_after_removed') and not public.is_company_owner(c))
  then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('routine_created','routine_changed','routine_paused','routine_resumed','routine_run','routine_deleted','routine_team_chat_on','routine_team_chat_off',
   'routine_text_changed','routine_model_changed','routine_skills_changed','routine_options_changed','routine_blueprint_used','routine_after_set','routine_after_removed')
  or routine is null or length(routine)>200 or (not stored and public.secret_like(routine))
  or (schedule is not null and schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$'
   and schedule !~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$')
  or ((schedule is null) = (act in ('routine_created','routine_changed')))
  then raise exception 'routineInvalid' using errcode='22023'; end if;
end $$;
