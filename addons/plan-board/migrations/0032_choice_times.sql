-- #2893: when each of a person's choices was made, so erasing a Company's Plan board data (store/erase.mjs) takes every
-- choice made before the request and keeps only those made after it. The row's one `set_at` is renewed by a change of any
-- choice, which kept every older choice with it. A choice written before this column existed has none, and so counts as
-- made before any request: an erasure asked for from now on takes it unless it is chosen again after the request.
-- A new choice adds its own `<column>_at` beside it, written by its store with the choice, and its line in the erasure.
alter table plan_board.person_settings
 add column colour_blind_at timestamptz,
 add column shortcuts_at timestamptz,
 add column ai_acts_at timestamptz,
 add column ai_agent_at timestamptz,
 add column layout_at timestamptz,
 add column planner_weekends_at timestamptz,
 add column templates_dismissed_at timestamptz;
