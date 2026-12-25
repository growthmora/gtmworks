-- #5084: who mentioned whom in which message of an Agent's Team chat, and whether they saw it. What it says stays in the Engine: a
-- message is known here by the number the page draws it by (lib/team-chat.ts, as team_chat_reactions), and no text is kept. The bell
-- draws a person's lines from these rows, and one new row is one notification on their browsers, so a message sent again tells once.
--
-- Only adds (ADR 0023): the previous release reads nothing of this table, and open_team_chat keeps its name, arguments and answer.

create table public.team_chat_mentions (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null,
 message_id bigint not null,
 -- Who is mentioned, and by whom: the message's writer, themselves when they name themselves, which tells nobody.
 person_id uuid not null references public.people(id) on delete cascade,
 by_person uuid not null references public.people(id) on delete cascade,
 -- Which of the message's mentions is theirs, counted from 0 in the order of its words: two of one name are drawn alike.
 place smallint not null,
 -- When the message was written, as the Engine says, which the times a chat was opened at (team_chat_opens) are held against.
 message_at timestamptz not null,
 read_at timestamptz,
 primary key (agent_id, message_id, person_id),
 foreign key (company_id, agent_id) references public.hermes_agents(company_id, id) on delete cascade,
 constraint team_chat_mentions_message check (message_id>=0),
 constraint team_chat_mentions_place check (place between 0 and 19)
);

create index team_chat_mentions_person on public.team_chat_mentions (person_id, company_id, message_at desc);
create index team_chat_mentions_agent on public.team_chat_mentions (company_id, agent_id);
create index team_chat_mentions_by on public.team_chat_mentions (by_person);

alter table public.team_chat_mentions enable row level security;
-- No policy and no grant: every row is written and read through the functions below.
revoke all on table public.team_chat_mentions from anon, authenticated;
grant all on table public.team_chat_mentions to service_role;

-- The Members who may read an Agent's Team chat, for one who may write in it: whom a message there may mention. A Viewer is one of
-- them; a Member who left is not.
create function public.team_chat_readers(c uuid, agent uuid) returns table(person uuid, name text, username text)
language sql stable security definer set search_path='' as $$
 select p.id, p.name, p.username from public.members m join public.people p on p.id=m.person_id
  where m.company_id=c and m.removed_at is null
   and exists(select 1 from public.hermes_agents h where h.id=team_chat_readers.agent and h.company_id=c)
   and public.conversation_can_write(c) and public.can_see_agent(c,team_chat_readers.agent)
   and public.agent_visible_to(c,m.person_id,team_chat_readers.agent)
  order by p.name, p.id;
$$;
revoke all on function public.team_chat_readers(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.team_chat_readers(uuid,uuid) to authenticated;

-- The mentions of one stored message, written by gtmworks's server alone, which checked the writer and read the message in the Engine
-- (lib/team-chat-mentions.mjs). Each person is checked again as the row is written: an active Member who sees the Agent now, or no
-- row. It is read already for the writer themselves, for one who has the chat open and visible (`looking`), and for one who opened the
-- chat since the message was written. Answers those to be told: a row new here and not read, so the same message again tells nobody.
create function public.write_team_chat_mentions(c uuid, agent uuid, message bigint, at timestamptz, writer uuid, people uuid[], looking uuid[]) returns setof uuid
language sql security definer set search_path='' as $$
 -- One at a time with an opening of the chat by each of them (open_team_chat), so one of the two sees the other: a chat opened as this
 -- is written leaves the mention read and tells nobody. The people are taken in one order, so two messages never wait on each other.
 select pg_advisory_xact_lock(hashtextextended('team_chat_seen:'||write_team_chat_mentions.agent||':'||p.person,0))
  from (select distinct n.person from unnest(people) n(person) order by n.person) p;
 with written as (
  insert into public.team_chat_mentions(company_id,agent_id,message_id,person_id,by_person,place,message_at,read_at)
   select c, write_team_chat_mentions.agent, write_team_chat_mentions.message, n.person, writer, n.place-1, write_team_chat_mentions.at,
     case when n.person=writer or n.person=any(looking)
      or exists(select 1 from public.team_chat_opens o where o.person_id=n.person and o.agent_id=write_team_chat_mentions.agent and o.opened_at>=write_team_chat_mentions.at) then now() end
    from unnest(people) with ordinality n(person,place)
    where exists(select 1 from public.hermes_agents h where h.id=write_team_chat_mentions.agent and h.company_id=c)
     and exists(select 1 from public.members m where m.company_id=c and m.person_id=n.person and m.removed_at is null)
     and public.agent_visible_to(c,n.person,write_team_chat_mentions.agent)
   on conflict on constraint team_chat_mentions_pkey do nothing
   returning person_id, read_at)
 select person_id from written where read_at is null;
$$;
revoke all on function public.write_team_chat_mentions(uuid,uuid,bigint,timestamptz,uuid,uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.write_team_chat_mentions(uuid,uuid,bigint,timestamptz,uuid,uuid[],uuid[]) to service_role;

-- Which of a page's messages mention the reader, and which of each message's mentions is theirs, so their own is marked for them.
create function public.team_chat_mentions_of(c uuid, agent uuid, messages bigint[]) returns table(message bigint, place smallint)
language sql stable security definer set search_path='' as $$
 select n.message_id, n.place from public.team_chat_mentions n
  where n.company_id=c and n.agent_id=team_chat_mentions_of.agent and n.person_id=auth.uid() and n.message_id=any(team_chat_mentions_of.messages)
   and public.can_see_agent(c,team_chat_mentions_of.agent);
$$;
revoke all on function public.team_chat_mentions_of(uuid,uuid,bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.team_chat_mentions_of(uuid,uuid,bigint[]) to authenticated;

-- The reader's own lines in the bell: how many are unread, and the unread and newest fifty, each with who, in which Agent's Team chat
-- and at which message. One of an Agent they no longer see is neither counted nor listed, and one they wrote themselves is none.
create function public.my_team_chat_mentions(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with mine as materialized (
  select n.agent_id, h.name agent, n.message_id, n.by_person, p.name, n.message_at, n.read_at from public.team_chat_mentions n
   join public.hermes_agents h on h.id=n.agent_id join public.people p on p.id=n.by_person
   where n.company_id=c and n.person_id=auth.uid() and n.by_person<>n.person_id and public.can_see_agent(c,n.agent_id))
 select jsonb_build_object('unread',(select count(*) from mine where read_at is null),
  'mentions',coalesce((select jsonb_agg(jsonb_build_object('agent',l.agent_id,'agentName',l.agent,'message',l.message_id,'by',l.by_person,'name',l.name,'at',l.message_at,'read',l.read_at is not null) order by l.message_at desc, l.message_id)
   from (select * from mine order by (read_at is null) desc, message_at desc limit 50) l),'[]'::jsonb));
$$;
revoke all on function public.my_team_chat_mentions(uuid) from public,anon,authenticated,service_role;
grant execute on function public.my_team_chat_mentions(uuid) to authenticated;

-- One of the reader's own, or every one of the Company with no message named, marked read or unread by them.
create function public.mark_team_chat_mentions(c uuid, is_read boolean, agent uuid default null, message bigint default null) returns void
language sql security definer set search_path='' as $$
 update public.team_chat_mentions n set read_at=case when is_read then now() end
  where n.company_id=c and n.person_id=auth.uid() and n.by_person<>n.person_id and (n.read_at is not null)<>is_read
   and (mark_team_chat_mentions.agent is null or n.agent_id=mark_team_chat_mentions.agent and n.message_id=mark_team_chat_mentions.message);
$$;
revoke all on function public.mark_team_chat_mentions(uuid,boolean,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.mark_team_chat_mentions(uuid,boolean,uuid,bigint) to authenticated;

-- What a mention's notification says and the browsers it goes to: the person's own, while they are a Member who sees the Agent. The
-- switch is each browser's; the one for an Agent's answers (answers_told) is not a mention's.
create function public.team_chat_mention_browsers(c uuid, p uuid, agent uuid, writer uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('slug',o.slug,'agent',a.name,'by',w.name,'browsers',s.browsers)
 from public.members m join public.companies o on o.id=m.company_id join public.people w on w.id=writer
  join public.hermes_agents a on a.company_id=m.company_id and a.id=team_chat_mention_browsers.agent
  cross join lateral (select jsonb_agg(jsonb_build_object('person',b.person_id,'endpoint',b.endpoint,'p256dh',b.p256dh,'auth',b.auth,
    'made',(extract(epoch from b.made_at)*1000000)::bigint::text) order by b.endpoint) browsers
   from public.push_subscriptions b where b.company_id=m.company_id and b.person_id=m.person_id) s
 where m.company_id=c and m.person_id=p and m.removed_at is null and s.browsers is not null and public.agent_visible_to(c,p,a.id);
$$;
revoke all on function public.team_chat_mention_browsers(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.team_chat_mention_browsers(uuid,uuid,uuid,uuid) to service_role;

-- A Team chat opened (#1028) is seen up to `seen`, and so are the reader's mentions in it written by then.
create or replace function public.open_team_chat(c uuid, agent uuid, seen timestamptz default now()) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.hermes_agents h where h.id=open_team_chat.agent and h.company_id=c)
  or not public.can_see_agent(c, open_team_chat.agent) then return false; end if;
 -- One at a time with a mention of the reader being written (write_team_chat_mentions).
 perform pg_advisory_xact_lock(hashtextextended('team_chat_seen:'||open_team_chat.agent||':'||auth.uid(),0));
 insert into public.team_chat_opens(company_id, person_id, agent_id, opened_at)
  values (c, auth.uid(), open_team_chat.agent, least(coalesce(open_team_chat.seen, now()), now()))
  on conflict (person_id, agent_id) do update set opened_at=greatest(public.team_chat_opens.opened_at, excluded.opened_at);
 update public.team_chat_mentions n set read_at=now()
  where n.company_id=c and n.person_id=auth.uid() and n.agent_id=open_team_chat.agent and n.read_at is null and n.message_at<=least(coalesce(open_team_chat.seen, now()), now());
 return true;
end $$;
