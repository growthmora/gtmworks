-- #3339: a Task archived or restored from the Kanban board writes one row of the Company's Activity log under the
-- person's name, with the Task's id and its title as it was. The Task is the Engine's, on its own board (ADR 0033): this
-- step adds no table and keeps nothing of it. The Engine's own `archived` event names no actor, so without this row nobody
-- can learn who took a finished Task out of the record, or when.
--
-- The row reuses the Task log's function and source (log_board_task, board_task, #2159): its list of acts gains the two
-- acts, and its one-act-one-row index still writes a retried row once. Additive: the previous release writes none of these
-- rows and nothing already in the log changes.
create or replace function public.log_board_task(c uuid, act text, agent uuid, task text, title text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); named text;
begin
 if me is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=me and m.removed_at is null and m.role in ('owner','manager','contributor'))
  then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or act is null or act not in ('task_reclaimed','task_reassigned','run_terminated','task_archived','task_restored')
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 if agent is not null then
  select a.name into named from public.hermes_agents a where a.id=agent and a.company_id=c;
  if named is null then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,me,public.log_actor_kind(c,me),(select name from public.people where id=me),'company',agent,
   act,jsonb_strip_nulls(jsonb_build_object('task',task,'title',left(btrim(coalesce(title,'')),200),'agent_name',named,'change',change)),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
end $$;

comment on function public.log_board_task(uuid,text,uuid,text,text,uuid) is
 'One Activity row of an act on a Kanban Task: a reclaim, a reassign, an ended Run, an archive or a restore, under the person''s name, with the Task''s id and its title and Agent (#2159, #3339).';
