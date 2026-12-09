-- #2157: a Task made from the board is one row of the Company's Activity log under the maker's name. The Task itself is
-- the Engine's (ADR 0033) and gtmworks keeps only who made it beside it (kanban_cards.made_by); this row says what was
-- made, its title and the column the Engine put it in, so the log reads "created the task «title»: Triage". One Task is
-- one row, however often the request that made it is retried with the same Engine idempotency key: the function finds
-- the row it already wrote and answers without a second one.
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in (
 'work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards','member_invitations','reply_card_answers',
 'channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies','conversation_archives','channel_archives',
 'engine_dashboard','company_links','conversation_deletes','company_addons','company_guests','kanban_cards'));
create sequence public.kanban_card_log_seq;

-- The row, written by the route that made the Task once the Engine holds it and gtmworks's row beside it is kept. A
-- Viewer is refused here too, before anything is written. `placed` is the Engine's status the Task was given, not the
-- column whose "+" was pressed: the Engine decides where a new Task goes.
create function public.log_kanban_card_made(c uuid, task text, title text, placed text) returns void
 language plpgsql security definer set search_path='' as $$
declare named text:=btrim(coalesce(log_kanban_card_made.title,''));
begin
 if not public.work_can_edit(c) then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' or named='' or char_length(named)>500
  or placed is null or placed !~ '^[A-Za-z][A-Za-z0-9_-]{0,63}$' then raise exception 'cardInvalid' using errcode='22023'; end if;
 if exists(select 1 from public.company_log l where l.company_id=c and l.source='kanban_cards' and l.details->>'task_id'=log_kanban_card_made.task) then return; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values (c,auth.uid(),'person',(select name from public.people where id=auth.uid()),'company','kanban_card_made',
   jsonb_build_object('task_id',task,'title',named,'column',placed),'kanban_cards',nextval('public.kanban_card_log_seq'),now());
end $$;
revoke all on function public.log_kanban_card_made(uuid,text,text,text) from public,anon,service_role;
grant execute on function public.log_kanban_card_made(uuid,text,text,text) to authenticated;
