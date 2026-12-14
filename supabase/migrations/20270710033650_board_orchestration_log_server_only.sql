-- #3365: only the server writes the Activity log's row of a change to the Kanban board's orchestration settings. The
-- function could not see whether the Engine's settings changed: an Owner could call it from the browser with any setting,
-- any value and any Agent and put a change in the Company's log that Owners read, one the Engine never did (#2163). It
-- takes its person from the server now, as log_board_task does (#3357), and is the server's alone.
--
-- The first step of a staged change (ADR 0023): it only adds. The release an update replaces keeps the function it calls
-- (20270625021630_board_orchestration_log.sql), and its calls reach it until the cutover
-- (20270710033651_board_orchestration_log_server_only_cutover.sql) takes it away once this release's app answers. The new
-- function carries every argument the old one had, in order, and the person at its end; the cutover drops the old signature
-- and gives this one the person's default of none, so a call that names no person still reaches it and is refused. Its list
-- of settings, its one-change-one-row index and the log's source stay exactly as they were, so nothing already in the log
-- changes. The writer is the server's own (lib/company-orchestration.mjs), which passes the person the route checked.
create function public.log_board_orchestration(c uuid, act text, agent uuid, setting text, value text, change uuid, person uuid) returns void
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
comment on function public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid) is
 'One Activity row of a change to the Kanban board''s orchestration settings: the setting, what it went to and the Agent it names, under the Owner''s name the server names (#2163); the server''s alone (#3365).';
revoke all on function public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid) to service_role;
