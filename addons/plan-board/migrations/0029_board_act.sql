-- #2451: Create board with AI. The Add-on's half of a board act (gtmworks's half is public.plan_board_acts,
-- supabase/migrations/20270702024510_plan_board_board_act.sql): asked on the person's Drawer, in no card or list, its
-- suggestion {"name","lists":[{"name","cards":[{"name","description"}]}]} the board the main Agent proposes.
alter table plan_board.agent_acts drop constraint agent_acts_act_check;
alter table plan_board.agent_acts add constraint agent_acts_act_check check (act in ('summary','checklist','cover','card','board'));
alter table plan_board.agent_acts drop constraint agent_acts_where;
alter table plan_board.agent_acts add constraint agent_acts_where check (case
 when act='card' then card_id is null and list_id is not null and (image is not null or decided_at is not null)
 when act='board' then card_id is null and list_id is null and image is null
 else card_id is not null and list_id is null and image is null end);
