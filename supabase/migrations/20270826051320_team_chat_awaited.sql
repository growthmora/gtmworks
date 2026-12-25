-- #5132: who is still to be told of which message of an Agent's Team chat, so a gtmworks that starts again while a Turn runs tells
-- them all the same (lib/team-chat-told.mjs). One row for a message on its way, written as the Engine accepts it and removed when
-- everyone is told, or a day later. It names the Engine's Run and send, and holds no word of the chat.
--
-- Only adds (ADR 0023): the previous release reads and writes nothing of this table.

create table public.team_chat_awaited (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null,
 -- The Run the message is, and the Engine's id of its send once the Run says it, which the stored message carries.
 run_id text not null,
 delivery_id text,
 -- Who wrote it, told of its answer, and the Members it mentions who are still to be told of it.
 person_id uuid not null references public.people(id) on delete cascade,
 mentions uuid[] not null default '{}',
 -- The questions and Permission requests of the Run its writer was told of, by the Engine's ids, and when they were told of its end.
 asked text[] not null default '{}',
 told_at timestamptz,
 since timestamptz not null default now(),
 primary key (agent_id, run_id),
 foreign key (company_id, agent_id) references public.hermes_agents(company_id, id) on delete cascade,
 constraint team_chat_awaited_run check (char_length(run_id) between 1 and 200),
 constraint team_chat_awaited_delivery check (delivery_id ~ '^[a-z0-9]{16,80}$'),
 constraint team_chat_awaited_mentions check (cardinality(mentions)<=20)
);

create index team_chat_awaited_agent on public.team_chat_awaited (company_id, agent_id);
create index team_chat_awaited_person on public.team_chat_awaited (person_id);

alter table public.team_chat_awaited enable row level security;
-- No policy and no grant: gtmworks's server alone reads and writes it.
revoke all on table public.team_chat_awaited from anon, authenticated;
grant all on table public.team_chat_awaited to service_role;
