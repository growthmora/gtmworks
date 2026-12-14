-- #3365, the cutover (ADR 0023): the function the previous release wrote an orchestration change through is taken away now
-- that this release's app answers, so no signed-in session keeps a way to put a change in the Company's log. Its name only,
-- never a table: the function left in its place is the server's alone (20270710033650_board_orchestration_log_server_only.sql).
-- The person's default of none is added here rather than in the first step, so the previous release's calls kept matching
-- its own function exactly until it was gone; a call that names no person now reaches the server's function and is refused.
-- The body is the first step's: a function's defaults cannot be changed by ALTER, so the replacement repeats it.
drop function public.log_board_orchestration(uuid,text,uuid,text,text,uuid);
create or replace function public.log_board_orchestration(c uuid, act text, agent uuid, setting text, value text, change uuid, person uuid default null) returns void
 language plpgsql security definer set search_path='' as $$
declare named text; kept uuid;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role='owner')
  then raise exception 'boardOrchestrationNotAllowed' using errcode='42501'; end if;
 if change is null then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
 if act is distinct from 'orchestration_changed' then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
 if setting is null or setting not in ('orchestrator_profile','default_assignee','auto_decompose','auto_promote_children')
  then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
 if setting in ('auto_decompose','auto_promote_children') then
  if agent is not null or value is null or value not in ('on','off') then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
 else
  if value is null or value not in ('agent','none') then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
  if value='agent' then
   select a.id, a.name into kept, named from public.hermes_agents a where a.id=agent and a.company_id=c;
   if kept is null then raise exception 'boardOrchestrationLineUnknown' using errcode='22023'; end if;
  elsif agent is not null then raise exception 'boardOrchestrationLineUnknown' using errcode='22023';
  end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select name from public.people where id=person),'company',
   case when setting in ('orchestrator_profile','default_assignee') then kept else null end,
   act,jsonb_strip_nulls(jsonb_build_object('setting',setting,'value',value,'agent_name',named,'change',change,'private','owners')),
   'board_orchestration',nextval('public.board_orchestration_log_ids'),now())
  on conflict do nothing;
end $$;
