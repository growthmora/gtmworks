-- #3704: a board's label may have no colour (Trello's Remove color, design-reference-layout): `none`, beside the thirty
-- colours of 0006_open_card.sql (labels.mjs). The store checks the set; the database keeps it.
alter table plan_board.labels drop constraint labels_colour_check;
alter table plan_board.labels add constraint labels_colour_check check (colour='none' or colour ~ '^(green|yellow|orange|red|purple|blue|sky|lime|pink|black)(_subtle|_bold)?$');
