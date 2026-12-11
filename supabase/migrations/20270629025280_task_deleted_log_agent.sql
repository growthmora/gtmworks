-- #2528: a Task deleted for good (#2161) is logged under the Agent it was given to. The log row of every other Task act names its Agent
-- (log_board_task), and company_log_read hides a row naming an Agent from a Member who may not see that Agent; the delete's row named
-- none, so a Viewer shown no Ads Agent still read the title of a Task deleted from it. The function takes the Agent (or null) and
-- refuses one that is not the Company's, as log_board_task does.
--
-- The first step of a staged change (ADR 0023): it only adds. The release an update replaces still calls the five-argument
-- log_task_deleted of #2161 while it serves, so that function stays beside this overload until the cutover
-- (20270629025281_task_deleted_log_agent_cutover.sql) takes it away once this release's app answers.

-- One line of a Task delete for Company `c`, by the calling Administrator or Manager alone: a Contributor and a Viewer are refused
-- by the database as the route refuses them before the Engine is asked. `board` is the Engine's board slug the Task was on, `task`
-- its id, `title` its title, `agent` the Agent the Task was given to (or null), `change` the one id of the act.
create function public.log_task_deleted(c uuid, board text, task text, title text, agent uuid, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage_company(c) then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or board is null or board !~ '^[a-z0-9][a-z0-9_-]{0,63}$'
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 if agent is not null and not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select p.name from public.people p where p.id=auth.uid()),'company',agent,
   'task_deleted',jsonb_build_object('task',task,'board',board,'title',left(btrim(coalesce(title,'')),200),'change',change),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
 delete from public.kanban_cards k where k.company_id=c and k.board=log_task_deleted.board and k.task_id=log_task_deleted.task;
end $$;
revoke all on function public.log_task_deleted(uuid,text,text,text,uuid,uuid) from public,anon,service_role;
grant execute on function public.log_task_deleted(uuid,text,text,text,uuid,uuid) to authenticated;
