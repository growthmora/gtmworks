-- #1027 (spec #1017; ADR 0037): who wrote each message a person sends in an Agent's team chat. The chat itself is the
-- Engine's Bot Chat and gtmworks keeps none of its messages; the Engine keeps no person's name, so one row here names the
-- Member for the Run's delivery_id, which the stored message carries as `bot:<delivery_id>`. No text of any message is
-- kept.
--
-- Only adds (ADR 0023): the previous release knows no team chat and reads nothing of this table.

create table public.team_chat_writers (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 delivery_id text not null,
 created_at timestamptz not null default now(),
 primary key (delivery_id),
 constraint team_chat_writers_delivery check (delivery_id ~ '^[a-z0-9]{16,80}$')
);

create index team_chat_writers_agent on public.team_chat_writers (company_id, agent_id);

alter table public.team_chat_writers enable row level security;

-- A Member reads the rows of the Agents they may see; nobody edits them. There is no insert, update or delete policy: a
-- row is written by the function below, which is the server's way.
create policy team_chat_writers_read on public.team_chat_writers for select to authenticated
 using (public.can_see_agent(company_id, agent_id));

-- A Member reads the rows; nothing else is granted, and the function below (security definer) is the one way a row is
-- written. The service role keeps the table as every other table.
revoke all on table public.team_chat_writers from anon, authenticated;
grant select on table public.team_chat_writers to authenticated;
grant all on table public.team_chat_writers to service_role;

-- Who wrote one message: the signed-in Member, on an Agent of their Company that they may talk to, as a Conversation's send
-- is checked (conversation_can_write: an active Member, not a Viewer). The same delivery written again is the same row.
create function public.write_team_chat_writer(c uuid, agent uuid, delivery text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.conversation_can_write(c) then raise exception 'teamChatNotAllowed' using errcode='42501'; end if;
 if coalesce(delivery,'') !~ '^[a-z0-9]{16,80}$' then raise exception 'teamChatMessageInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_writer.agent and h.company_id=c)
  or not public.agent_visible_to(c,auth.uid(),write_team_chat_writer.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_writers(company_id,agent_id,person_id,delivery_id)
  values (c,write_team_chat_writer.agent,auth.uid(),write_team_chat_writer.delivery)
  on conflict on constraint team_chat_writers_pkey do nothing;
end $$;
revoke all on function public.write_team_chat_writer(uuid,uuid,text) from public,anon,service_role;
grant execute on function public.write_team_chat_writer(uuid,uuid,text) to authenticated;
