-- Keyboard shortcuts turned on or off by a person (#1841, spec #1365 story 77): while they are off, the board's
-- single-key shortcuts answer nothing, on every board. It is the person's own choice, beside their colour-blind mode.
alter table plan_board.person_settings add column shortcuts boolean not null default true;
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372) and their keyboard shortcuts (#1841).';
