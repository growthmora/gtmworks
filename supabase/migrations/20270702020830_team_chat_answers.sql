-- #2083 (spec #2076; ADR 0041 items 6 and 7): who answered an Agent's question or Permission request in its Team chat. The
-- prompt is the Engine's, answered through the watch with the session's own reply methods, and the Engine keeps no person's
-- name for it, so one row here names the Member for the prompt's id. No text of the chat is kept: the Company, the Agent,
-- the Member, the Engine's id of the prompt and the moment; never the question, the answer or the choice.
--
-- Only adds (ADR 0023): the previous release knows no answer in a Team chat and reads nothing of this table.

create table public.team_chat_answers (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 prompt_id text not null,
 created_at timestamptz not null default now(),
 primary key (agent_id, prompt_id),
 -- The Engine's own id of a prompt (a short hex word), never words of the chat.
 constraint team_chat_answers_prompt check (prompt_id ~ '^[A-Za-z0-9_@-]{1,120}$')
);

create index team_chat_answers_agent on public.team_chat_answers (company_id, agent_id, created_at);

alter table public.team_chat_answers enable row level security;

-- A Member reads the rows of the Agents they may see; nobody edits them. There is no insert, update or delete policy: a
-- row is written by the function below, which is the server's way, and read through the second, which names the Member.
create policy team_chat_answers_read on public.team_chat_answers for select to authenticated
 using (public.can_see_agent(company_id, agent_id));

revoke all on table public.team_chat_answers from anon, authenticated;
grant select on table public.team_chat_answers to authenticated;
grant all on table public.team_chat_answers to service_role;

-- Who answered one prompt, written by gtmworks's server alone once the Engine took the answer: the route has already checked
-- the signed-in Member (an active Member who is not a Viewer, on an Agent they may see), and this function checks the same of
-- the person it is given, so a row is never kept for a Viewer, a Member who left or an Agent the person may not see. No
-- signed-in caller has it: a Member's browser cannot write a name beside a prompt. The first answer settles a prompt, so the
-- first row keeps its name.
create function public.write_team_chat_answer(c uuid, agent uuid, person uuid, prompt text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_answer.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if prompt is null or prompt !~ '^[A-Za-z0-9_@-]{1,120}$' then raise exception 'teamChatAnswerInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_answer.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_answer.person,write_team_chat_answer.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_answers(company_id,agent_id,person_id,prompt_id)
  values (c,write_team_chat_answer.agent,write_team_chat_answer.person,write_team_chat_answer.prompt)
  on conflict on constraint team_chat_answers_pkey do nothing;
end $$;
revoke all on function public.write_team_chat_answer(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.write_team_chat_answer(uuid,uuid,uuid,text) to service_role;

-- Who answered the prompts named, of an Agent's Team chat, for a reader who may see the Agent. The name is read through the
-- row, so a Member who left the Company keeps it beside what they answered.
create function public.team_chat_answers_of(c uuid, agent uuid, prompts text[]) returns table(prompt_id text, answered_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select a.prompt_id, a.created_at, p.name from public.team_chat_answers a join public.people p on p.id=a.person_id
  where a.company_id=c and a.agent_id=team_chat_answers_of.agent and a.prompt_id=any(team_chat_answers_of.prompts)
   and public.can_see_agent(c, team_chat_answers_of.agent);
$$;
revoke all on function public.team_chat_answers_of(uuid,uuid,text[]) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_answers_of(uuid,uuid,text[]) to authenticated;
