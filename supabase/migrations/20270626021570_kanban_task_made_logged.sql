-- #2157: a Task made from the board is one row of the Company's Activity log under the maker's name. The Task itself is
-- the Engine's (ADR 0033) and gtmworks keeps only who made it beside it (kanban_cards.made_by); this row says what was
-- made, its title and the column the Engine put it in, so the log reads "created the task «title»: Triage". The row
-- names the Agent the Task was given to, so the log's own read policy hides it from a Member the Agent is hidden from,
-- exactly as the board and the Task window do. One Task is one row, however often the request that made it is retried
-- with the same Engine idempotency key: a unique row per company and Task and an `on conflict do nothing` make that true
-- even when two retries arrive at once.
-- This migration sorts after #2163's and #2135's, which re-add the same constraint for their own sources: its list is kept
-- whole (`board_orchestration`, `outside_assistant`) and kanban_cards is added beside them (#2157, ADR 0047).
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in (
 'work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards','member_invitations','reply_card_answers',
 'channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies','conversation_archives','channel_archives',
 'engine_dashboard','company_links','conversation_deletes','company_addons','company_guests','board_orchestration','outside_assistant','kanban_cards'));
create sequence public.kanban_card_log_seq;
create unique index company_log_kanban_task on public.company_log(company_id,(details->>'task_id')) where source='kanban_cards';

-- The row, written by the route that made the Task once the Engine holds it and gtmworks's row beside it is kept. The
-- caller must be the person that row says made the Task, so no writer can put a creation in the Company's history for a
-- Task they did not make; a Viewer is refused by work_can_edit and by the policy. `placed` is the Engine's status the
-- Task was given, not the column whose "+" was pressed: the Engine decides where a new Task goes. `agent` is the Agent
-- it was given, or none; the row's own policy hides a hidden Agent's Task from the readers who may not see it.
create function public.log_kanban_card_made(c uuid, task text, title text, placed text, agent uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare named text:=btrim(coalesce(log_kanban_card_made.title,''));
begin
 if not public.work_can_edit(c) then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' or named='' or char_length(named)>500
  or placed is null or placed !~ '^[A-Za-z][A-Za-z0-9_-]{0,63}$' then raise exception 'cardInvalid' using errcode='22023'; end if;
 if agent is not null and not exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c) then
  raise exception 'cardInvalid' using errcode='22023';
 end if;
 if not exists(select 1 from public.kanban_cards k where k.company_id=c and k.task_id=task and k.made_by=auth.uid()) then
  raise exception 'cardNotAllowed' using errcode='42501';
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values (c,auth.uid(),'person',(select name from public.people where id=auth.uid()),'company',agent,'kanban_card_made',
   jsonb_build_object('task_id',task,'title',named,'column',placed),'kanban_cards',nextval('public.kanban_card_log_seq'),now())
  on conflict do nothing;
end $$;
revoke all on function public.log_kanban_card_made(uuid,text,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_kanban_card_made(uuid,text,text,text,uuid) to authenticated;
