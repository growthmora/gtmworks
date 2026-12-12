-- #2893: when each of a person's choices was made, so erasing a Company's Plan board data (store/erase.mjs) takes every
-- choice made before the request and keeps only those made after it. The row's one `set_at` is renewed by a change of any
-- choice, which kept every older choice with it. A choice written before this column existed takes its row's `set_at`,
-- the latest time it can have been made: an erasure asked for before the upgrade and still to run keeps what it kept
-- before (a row changed after its request keeps its choices), and one asked for after takes it unless it is chosen again.
-- A new choice adds its own `<column>_at` beside it, written by its store with the choice, and its line in the erasure.
alter table plan_board.person_settings
 add column colour_blind_at timestamptz,
 add column shortcuts_at timestamptz,
 add column ai_acts_at timestamptz,
 add column ai_agent_at timestamptz,
 add column layout_at timestamptz,
 add column planner_weekends_at timestamptz,
 add column templates_dismissed_at timestamptz;
update plan_board.person_settings set colour_blind_at=set_at, shortcuts_at=set_at, ai_acts_at=set_at, ai_agent_at=set_at,
 layout_at=set_at, planner_weekends_at=set_at, templates_dismissed_at=set_at;
