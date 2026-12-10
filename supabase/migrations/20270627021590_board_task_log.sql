-- #2159: a Member who may write reclaims a Task its warning flags name, gives it to another Agent, or ends a running Run
-- from the Task window. The Task, its Runs and its Agent are the Engine's, on its own Kanban board (ADR 0033): this step
-- adds no table and keeps none of them. What gtmworks keeps is who did it, and when: one row of the Activity log under the
-- person's name, which the log's own policy shows to every Member who sees the Agent the row names.
--
-- The row is written once the Engine has done the act, by the person's own session (lib/company-card-recovery.mjs): one
-- action names the act, the Task (its id and its title as it was) and the Agent it concerns, never a profile name. The log's
-- source is board_task. Additive: the previous release writes none of them. This migration sorts after #2157's, which
-- re-added the same constraint for kanban_cards: its list is kept whole and board_task is added beside it (ADR 0047).
create sequence public.board_task_log_ids;
revoke all on sequence public.board_task_log_ids from public,anon,authenticated,service_role;

alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in
 ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards',
  'member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies',
  'conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes','company_addons','company_guests',
  'board_orchestration','outside_assistant','kanban_cards','board_task'));
-- One act is one row: a retry of a log write whose first answer was lost names the same change, and writes nothing more.
create unique index company_log_board_task_change on public.company_log ((details->>'change')) where source='board_task';

-- One line of a Task act for Company `c`, by the calling Member who is not a Viewer. `act` is `task_reclaimed`,
-- `task_reassigned` or `run_terminated`; `agent` is the Agent the act concerns (the one a reassign gives the Task to, the
-- one a reclaim or a terminate stops), checked against the Company, or none; `task` is the Engine's id of the Task and
-- `title` its title; `change` is the one id of the act, so a retry writes one row. A row's details name the Task and the
-- Agent, never a profile.
create function public.log_board_task(c uuid, act text, agent uuid, task text, title text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); named text;
begin
 if me is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=me and m.removed_at is null and m.role in ('owner','manager','contributor'))
  then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or act is null or act not in ('task_reclaimed','task_reassigned','run_terminated')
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
revoke all on function public.log_board_task(uuid,text,uuid,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_board_task(uuid,text,uuid,text,text,uuid) to authenticated;
