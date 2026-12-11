-- A person's own use of AI on the Plan board (#2584): whether a Plan card's AI acts (summarise, suggest a checklist, make a
-- cover, make a card from an image) are offered to them, and the Agent their @ list offers first. Both are their own
-- choice, beside colour-blind mode and shortcuts, and change what that person is offered and no one else. The Agent is
-- kept by its id alone: it is no foreign key, because the Agents a person may mention are gtmworks's view
-- (plan_board.agent_picks), and an Agent no longer picked for them is simply not offered first.
alter table plan_board.person_settings add column ai_acts boolean not null default true;
alter table plan_board.person_settings add column ai_agent uuid;
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372), their keyboard shortcuts (#1841) and their use of AI, whether a card''s AI acts are offered to them and the Agent their @ list offers first (#2584).';
