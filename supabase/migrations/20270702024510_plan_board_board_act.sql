-- #2451: Create board with AI, from the Plan board's Create menu. A person describes a board and the Company's main
-- Agent proposes one (its name, lists and cards); the person makes it under their own name, or discards it. It is one
-- more AI act (#1385): asked on the person's own Drawer, the one board that is surely theirs and that no one else reads,
-- with no card and no list, and its Run's grant reaches that Drawer alone.
alter table public.plan_board_acts drop constraint plan_board_acts_act_check;
alter table public.plan_board_acts add constraint plan_board_acts_act_check check (act in ('summary','checklist','cover','card','board'));
alter table public.plan_board_acts drop constraint plan_board_acts_where;
-- A card made from an image is asked in a list; a board on the person's Drawer, in no card or list; every other act on a card.
alter table public.plan_board_acts add constraint plan_board_acts_where check (case when act='card' then card_id is null and list_id is not null
 when act='board' then card_id is null and list_id is null and prompt is not null else card_id is not null and list_id is null end);
