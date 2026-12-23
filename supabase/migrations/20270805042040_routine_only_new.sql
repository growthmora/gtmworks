-- #4204: a Routine may run only when something is new in an App. Turning that on, changing it or turning it off is one more
-- part of how a Routine runs, `only_new`; what it looks at stays in the Engine, and the log keeps who changed it.
-- The function is the one `20270720037070_routine_options.sql` left, with that one word added to both lists.
create or replace function public.log_routine_edit(c uuid, agent uuid, act text, routine text, value text, change uuid, stored boolean default false, routine_id text default null) returns void
language plpgsql security definer set search_path='' as $_$
begin
 perform public.check_routine_change(c,agent,act,routine,null,stored);
 if change is null or act not in ('routine_text_changed','routine_model_changed','routine_skills_changed','routine_options_changed')
  or (value is not null and (length(value)>1000 or public.secret_like(value)))
  or (act='routine_text_changed' and (value is null or value not in ('name','text','name text')))
  or (act='routine_options_changed' and (value is null
   or value !~ '^(repeat|grace|catch_up|effort|toolsets|also_to|failures_to|watch|after|only_new)( (repeat|grace|catch_up|effort|toolsets|also_to|failures_to|watch|after|only_new))*$'))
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
