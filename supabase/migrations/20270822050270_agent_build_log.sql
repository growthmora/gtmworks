-- #5027 (ADR 0089): the Activity log says who allowed or refused which build an Agent asked for: the repository, the issue's
-- number and its title. The Engine names nobody in what it keeps of a Permission request, so the row is gtmworks's own record of
-- a person's press. Written by the server alone, once it checked the person and the Engine took the choice
-- (lib/asked-build-log.mjs). `teller` is the person whose private Conversation it was asked in, and then the row is read as that
-- Conversation's others are; null in a Team chat, which every Member reads. `change` makes a write tried again one row.
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in
 ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards',
  'member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies',
  'conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes','company_addons','company_guests',
  'board_orchestration','outside_assistant','kanban_cards','board_task','agent_build'));
create unique index company_log_agent_build_change on public.company_log ((details->>'change')) where source='agent_build';

create function public.log_agent_build(c uuid, agent uuid, person uuid, allowed boolean, repository text, number bigint, title text, teller uuid, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare named text;
begin
 if person is null or allowed is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null
   and m.role in ('owner','manager','contributor')) then raise exception 'agentBuildNotAllowed' using errcode='42501'; end if;
 select a.name into named from public.hermes_agents a where a.id=agent and a.company_id=c;
 if named is null or change is null or repository is null or repository !~ '^[A-Za-z0-9._-]{1,100}/[A-Za-z0-9._-]{1,100}$'
  or number is null or number<1 then raise exception 'agentBuildUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select p.name from public.people p where p.id=person),'agent',agent,
   case when allowed then 'agent_build_allowed' else 'agent_build_refused' end,
   jsonb_strip_nulls(jsonb_build_object('agent_name',named,'build',jsonb_build_object('repository',repository,'number',number,'title',left(btrim(coalesce(title,'')),256)),
    'private',case when teller is not null then true end,'teller',teller,'change',change)),
   'agent_build',nextval('public.agent_log_ids'),now())
  on conflict do nothing;
end $$;
comment on function public.log_agent_build(uuid,uuid,uuid,boolean,text,bigint,text,uuid,uuid) is
 'One Activity row of a person''s press on a build an Agent asked for: who allowed or refused it, the repository, the issue''s number and its title (#5027); the server''s alone.';
revoke all on function public.log_agent_build(uuid,uuid,uuid,boolean,text,bigint,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.log_agent_build(uuid,uuid,uuid,boolean,text,bigint,text,uuid,uuid) to service_role;
