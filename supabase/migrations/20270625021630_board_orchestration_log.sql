-- #2163: an Administrator changes the Kanban board's orchestration settings and the Agents' descriptions the orchestrator
-- reads. The settings and the descriptions are the Engine's, in its own config.yaml and profile records (ADR 0033): this
-- step adds no table and keeps none of them. What gtmworks keeps is who changed one, and when: one row of the Activity log
-- under the Administrator's name, which only an Administrator reads.
--
-- The row is written once the Engine holds the change, by the Administrator's own session (lib/company-orchestration.mjs):
-- one action names the setting, what it went to and the Agent it names, never a profile name. The log's source is
-- board_orchestration and its lines are private to the Administrator. Additive: the previous release writes none of them.
create sequence public.board_orchestration_log_ids;
revoke all on sequence public.board_orchestration_log_ids from public,anon,authenticated,service_role;

alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in
 ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards',
  'member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies',
  'conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes','company_addons','company_guests',
  'board_orchestration'));
-- One change is one row: a retry of a log write whose first answer was lost names the same change, and writes nothing more.
create unique index company_log_board_orchestration_change on public.company_log ((details->>'change')) where source='board_orchestration';

-- One line of a board orchestration change for Company `c`, by the calling Administrator. `setting` is one of the four
-- knobs; `value` is `agent` or `none` for a profile setting, and `on` or `off` for a switch; `agent` is the Agent a profile
-- setting names, checked against the Company; `change` is the one id of the change, so a retry writes one row. A row's
-- details name the setting and the Agent, never a profile.
create function public.log_board_orchestration(c uuid, act text, agent uuid, setting text, value text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); named text; kept uuid;
begin
 if me is null or not public.is_company_owner(c) then raise exception 'boardOrchestrationNotAllowed' using errcode='42501'; end if;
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
  values(c,me,public.log_actor_kind(c,me),(select name from public.people where id=me),'company',
   case when setting in ('orchestrator_profile','default_assignee') then kept else null end,
   act,jsonb_strip_nulls(jsonb_build_object('setting',setting,'value',value,'agent_name',named,'change',change,'private','owners')),
   'board_orchestration',nextval('public.board_orchestration_log_ids'),now())
  on conflict do nothing;
end $$;
revoke all on function public.log_board_orchestration(uuid,text,uuid,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_board_orchestration(uuid,text,uuid,text,text,uuid) to authenticated;
