-- #2138 (ADR 0051): an act an Outside assistant makes on a Card of the Kanban board (move, change, comment, stop, continue,
-- pass, send back) is one row of the Company's Activity log under the person's name, naming the Assistant it came
-- through in `via` and the Agent the Card is given to, never the Card's title or a comment's words. The Card itself is the
-- Engine's Kanban task and the Engine keeps it (ADR 0033, ADR 0039): this adds no table and keeps nothing of it but its id.
--
-- The Assistant's name is read by one private function, public.outside_assistant_name(): the registered OAuth client the
-- request's token was issued to, as Auth keeps it, and only while the person's consent to that client stands. A browser
-- session, a revoked consent or a caller-chosen name has none, so no one can put another assistant's name on a row by hand.
-- A Task the assistant makes already has its row (log_kanban_card_made, #2157), which takes the assistant's name instead of
-- a second row. Additive: the previous release writes none of these rows.
create function public.outside_assistant_name() returns text
language plpgsql stable security definer set search_path='' as $$
declare client text; named text;
begin
 client:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'client_id';
 if client is null or auth.uid() is null then return null; end if;
 select btrim(left(btrim(regexp_replace(regexp_replace(coalesce(o.client_name,''),'[][[:cntrl:]]',' ','g'),'\s+',' ','g')),100))
  into named
  from auth.oauth_clients o
  where o.id=client::uuid and o.deleted_at is null
   and exists(select 1 from auth.oauth_consents s where s.user_id=auth.uid() and s.client_id=o.id and s.revoked_at is null);
 return nullif(named,'');
end $$;
revoke all on function public.outside_assistant_name() from public,anon,authenticated,service_role;

-- One act on a Card of Company `c` made through the caller's Outside assistant. `card` is the Engine's task id, `act` is one
-- of the eight acts, and `agent` is the Agent the Card is given to, when it has one the caller may see. The Role is the
-- browser's own for the same act: an Owner, a Manager or a Contributor moves, changes, comments, stops and continues;
-- an Owner or a Manager passes or sends back a review. The row's subject is the Company because the Card is the Engine's,
-- and its details are the Card's id and its Agent's name.
create function public.log_outside_assistant_card(c uuid, card text, act text, agent uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); mine text; named text; agent_name text;
begin
 select m.role into mine from public.members m where m.company_id=c and m.person_id=me and m.removed_at is null;
 if mine is null or mine='viewer' then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if act is null or act not in ('moved','changed','commented','stopped','continued','passed','sent_back')
  or card is null or card !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'cardLineUnknown' using errcode='22023'; end if;
 if act in ('passed','sent_back') and mine not in ('owner','manager') then raise exception 'cardNotAllowed' using errcode='42501'; end if;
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
end $$;
revoke all on function public.log_outside_assistant_card(uuid,text,text,uuid) from public,anon,service_role;
grant execute on function public.log_outside_assistant_card(uuid,text,text,uuid) to authenticated;

-- The row of a Task made from the board (#2157) takes the assistant's name when an Outside assistant made it, in the same
-- insert (a log row is permanent, so the name cannot be added later). The function is the one #2157 wrote with one more
-- argument, `assistant`, which defaults to none, so the browser's call is the call it was. The server alone calls it, with
-- the service role, with the OAuth client's registered name that /mcp read with the person's own token, held to the
-- column's own rule: no signed-in session can name an assistant on a row.
drop function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid);
create function public.log_kanban_card_made(c uuid, maker uuid, task text, title text, placed text, agent uuid, assistant text default null) returns void
 language plpgsql security definer set search_path='' as $$
declare named text:=btrim(coalesce(log_kanban_card_made.title,''));
begin
 if maker is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=maker and m.removed_at is null
   and m.role in ('owner','manager','contributor')) then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' or named='' or char_length(named)>500
  or placed is null or placed !~ '^[A-Za-z][A-Za-z0-9_-]{0,63}$' then raise exception 'cardInvalid' using errcode='22023'; end if;
 if assistant is not null and (assistant<>btrim(assistant) or char_length(assistant) not between 1 and 100 or assistant ~ '[[:cntrl:]]')
  then raise exception 'cardInvalid' using errcode='22023'; end if;
 if agent is not null and not exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c) then
  raise exception 'cardInvalid' using errcode='22023';
 end if;
 if not exists(select 1 from public.kanban_cards k where k.company_id=c and k.task_id=task and k.made_by=maker) then
  raise exception 'cardNotAllowed' using errcode='42501';
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at,via)
  values (c,maker,'person',(select name from public.people where id=maker),'company',agent,'kanban_card_made',
   jsonb_build_object('task_id',task,'title',named,'column',placed),'kanban_cards',nextval('public.kanban_card_log_seq'),now(),assistant)
  on conflict do nothing;
end $$;
revoke all on function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text) to service_role;

comment on function public.outside_assistant_name() is
 'The registered name of the OAuth client the request''s token was issued to, while the person''s consent stands; null for anything else (#2138).';
comment on function public.log_outside_assistant_card(uuid,text,text,uuid) is
 'An act an Outside assistant made on a Card of the Kanban board: its person, the Card''s id, its Agent and the registered assistant in the Activity log, never a title or a comment (#2138).';
