-- #3678: any Member who may write decides a Review (ADR 0050 item 6), so an Outside assistant's pass or send-back is logged
-- for a Contributor as for an Owner or a Manager; a Viewer is still refused, as for every Card act. The route's own gate
-- (lib/route-permissions.mjs, 'contributor') decides who may act; this row function only stops refusing the Contributor.
create or replace function public.log_outside_assistant_card(c uuid, card text, act text, agent uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare me uuid:=auth.uid(); mine text; named text; agent_name text;
begin
 select m.role into mine from public.members m where m.company_id=c and m.person_id=me and m.removed_at is null;
 if mine is null or mine='viewer' then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('moved','changed','commented','stopped','continued','passed','sent_back')
  or card is null or card !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'cardLineUnknown' using errcode='22023'; end if;
 if agent is not null then
  select a.name into agent_name from public.hermes_agents a where a.id=agent and a.company_id=c and public.agent_visible_to(c,me,a.id);
  if agent_name is null then raise exception 'cardAgentNotFound' using errcode='P0002'; end if;
 end if;
 named:=public.outside_assistant_name();
 if named is null then raise exception 'outsideAssistantRequired' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at,via)
  values(c,me,public.log_actor_kind(c,me),(select p.name from public.people p where p.id=me),'company',agent,'kanban_card_'||act,
   jsonb_strip_nulls(jsonb_build_object('card',card,'agent_name',agent_name)),
   'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
end $_$;
