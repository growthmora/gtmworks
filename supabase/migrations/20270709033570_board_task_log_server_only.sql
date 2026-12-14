-- #3357: only the server writes the Activity log's row of an act on a Kanban Task. The functions could not see whether the
-- Engine act they were told about (a reclaim, a reassign, an ended Run, an archive, a restore, a delete) happened: a
-- signed-in writer could call one with any Task id and any title and put an act on a Task of theirs in the Company's log
-- every Member reads. Each takes its person from the server now, as log_kanban_card_made does, and is the server's alone.
--
-- The first step of a staged change (ADR 0023): it only adds. The release an update replaces keeps its own functions, the
-- ones #2159, #2161, #2528 and #3339 wrote without a person, and its calls reach them until the cutover
-- (20270709033571_board_task_log_server_only_cutover.sql) takes them away once this release's app answers. Each new
-- function carries every argument the old one had, in order, and the person at its end, so an old call and a new one never
-- meet on one function. Their lists of acts, their one-act-one-row index and the log's source stay exactly as they were,
-- so nothing already in the log changes. The writers are the server's own (lib/board-task-log.mjs,
-- lib/company-board-delete.mjs), which pass the person the route checked.
create function public.log_board_task(c uuid, act text, agent uuid, task text, title text, change uuid, person uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare named text;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role in ('owner','manager','contributor'))
  then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or act is null or act not in ('task_reclaimed','task_reassigned','run_terminated','task_archived','task_restored')
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 if agent is not null then
  select a.name into named from public.hermes_agents a where a.id=agent and a.company_id=c;
  if named is null then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select name from public.people where id=person),'company',agent,
   act,jsonb_strip_nulls(jsonb_build_object('task',task,'title',left(btrim(coalesce(title,'')),200),'agent_name',named,'change',change)),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
end $$;
comment on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid) is
 'One Activity row of an act on a Kanban Task: a reclaim, a reassign, an ended Run, an archive or a restore, under the person''s name the server names, with the Task''s id and its title and Agent (#2159, #3339); the server''s alone (#3357).';
revoke all on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid) to service_role;

-- The delete's row and the forgetting of gtmworks's own row beside the Task in one step (#2161, #2528), the server's
-- alone for the same reason: only an Administrator's or a Manager's session reaches the delete, through the route.
create function public.log_task_deleted(c uuid, board text, task text, title text, agent uuid, change uuid, person uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role in ('owner','manager'))
  then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or board is null or board !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 if agent is not null and not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select p.name from public.people p where p.id=person),'company',agent,
   'task_deleted',jsonb_build_object('task',task,'board',board,'title',left(btrim(coalesce(title,'')),200),'change',change),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
 delete from public.kanban_cards k where k.company_id=c and k.board=log_task_deleted.board and k.task_id=log_task_deleted.task;
end $$;
comment on function public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid) is
 'One Activity row of a Task deleted for good, under the person''s name the server names, with the Task''s title as it was and its Agent, and gtmworks''s row beside the Task forgotten (#2161, #2528); the server''s alone (#3357).';
revoke all on function public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid) to service_role;
