-- #2598: the Planner's own settings (spec #2350, ADR 0045 item 5), each a person's own choice kept with their others:
-- whether its days ahead show the weekends, and whether they put the banner that leads to Connect apps away. A calendar
-- itself is never connected here: Google Calendar and Microsoft Outlook are Hermes's Apps, reached through Connect apps.
alter table plan_board.person_settings add column planner_weekends boolean not null default true;
alter table plan_board.person_settings add column planner_banner_dismissed boolean not null default false;
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372), their keyboard shortcuts (#1841), their use of AI, whether a card''s AI acts are offered to them and the Agent their @ list offers first (#2584), Home''s templates put away (#2458), and their Planner''s weekends and calendar banner (#2598).';
