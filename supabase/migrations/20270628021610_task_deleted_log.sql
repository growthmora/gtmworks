-- #2161: an Administrator or a Manager deletes a Task for good, from the Trash zone, the Task window or the bulk bar. The Task, its
-- comments, files and Runs are the Engine's, on its own Kanban board (ADR 0033), and they go with it: this step adds no table and
-- keeps none of them. What gtmworks keeps is who deleted which Task, and when, as one row of the Activity log under the person's
-- name with the Task's title as it was (the Task is gone, so the title is all that names it), and it forgets its own row beside the
-- Task (public.kanban_cards, who made it) in the same step, so the row goes with the Task at once and not at the worker's slow check.
--
-- The row is written once the Engine has deleted the Task, by the person's own session (lib/company-board-delete.mjs). It reuses
-- the Task log's source, board_task, and its one-act-one-row index (#2159): a retry of a write whose first answer was lost names
-- the same change and writes nothing more. Additive: the previous release writes none of it.
--
-- One line of a Task delete for Company `c`, by the calling Administrator or Manager alone: a Contributor and a Viewer are refused
-- by the database as the route refuses them before the Engine is asked. `board` is the Engine's board slug the Task was on, `task`
-- its id, `title` its title, `change` the one id of the act.
create function public.log_task_deleted(c uuid, board text, task text, title text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage_company(c) then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or board is null or board !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select p.name from public.people p where p.id=auth.uid()),'company',
   'task_deleted',jsonb_build_object('task',task,'board',board,'title',left(btrim(coalesce(title,'')),200),'change',change),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
 delete from public.kanban_cards k where k.company_id=c and k.board=log_task_deleted.board and k.task_id=log_task_deleted.task;
end $$;
revoke all on function public.log_task_deleted(uuid,text,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_task_deleted(uuid,text,text,text,uuid) to authenticated;
