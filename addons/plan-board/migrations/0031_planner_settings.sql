-- #2598: the Planner's own settings (spec #2350, ADR 0045 item 5), each a person's own choice kept with their others:
-- whether its days ahead show the weekends. No calendar is connected here, so Trello's calendar banner is not drawn and
-- has no setting (Omar, 2026-12-12, decision 0179).
alter table plan_board.person_settings add column planner_weekends boolean not null default true;
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372), their keyboard shortcuts (#1841), their use of AI, whether a card''s AI acts are offered to them and the Agent their @ list offers first (#2584), Home''s templates put away (#2458), and whether their Planner shows the weekends (#2598).';
