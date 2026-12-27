-- #5402 (ADR 0098): the Activity log says who saved a sign-in for the Company's Agents, from the box of which Agent, and for which
-- site. Never the name typed, never the password: those go to the Engine alone, whose own vault keeps them. Written by the
-- server alone, once it checked the Administrator and the Engine took what they typed (lib/sign-in-box.ts). The vault is the
-- Company's, so the row is read as any other of an Agent's, whichever chat the box was in. `change` makes a write tried again one row.
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in
 ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards',
  'member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies',
  'conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes','company_addons','company_guests',
  'board_orchestration','outside_assistant','kanban_cards','board_task','agent_build','sign_in'));
create unique index company_log_sign_in_change on public.company_log ((details->>'change')) where source='sign_in';

create function public.log_sign_in_saved(c uuid, agent uuid, person uuid, site text, change uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare named text;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null
   and m.role='owner') then raise exception 'signInNotAllowed' using errcode='42501'; end if;
 select a.name into named from public.hermes_agents a where a.id=agent and a.company_id=c;
 -- A site's address alone: no path, no words of a page, no name before an @.
 if named is null or change is null or site is null or site !~ '^https?://[^/?#@[:space:]]{1,255}$' then raise exception 'signInUnknown' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select p.name from public.people p where p.id=person),'agent',agent,'agent_sign_in_saved',
   jsonb_build_object('agent_name',named,'site',site,'change',change),'sign_in',nextval('public.agent_log_ids'),now())
  on conflict do nothing;
end $$;
comment on function public.log_sign_in_saved(uuid,uuid,uuid,text,uuid) is
 'One Activity row of a sign-in an Administrator saved for the Company''s Agents: who, from which Agent''s box and for which site, never what was typed (#5402); the server''s alone.';
revoke all on function public.log_sign_in_saved(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.log_sign_in_saved(uuid,uuid,uuid,text,uuid) to service_role;
