-- The board's Power-Ups (#2449, spec #2350; decided by Omar, 2026-12-11): List Limits becomes a board feature its Admins
-- add and remove like the others (#1386), and Voting gets its settings, who may vote and whether the count shows before
-- a person votes. Outside services are links to gtmworks's Connect apps, so nothing of theirs is kept here.
-- `list_limits`: whether the board offers its lists' card limits. Off, each list keeps its limit (0004_list_menu.sql) and
-- nothing shows or sets it; on again, it is back. A board whose lists already hold a limit keeps the feature on, so no
-- board loses what it shows.
-- `voting_from`: who may vote while Voting is on, the reference's two choices mapped onto the board: its Members and
-- Admins (`members`), or anyone of the Company who reads the board and changes boards (`company`).
-- `votes_hidden`: whether a card's votes are hidden from a person until they vote on it.
alter table plan_board.boards
 add column list_limits boolean not null default false,
 add column voting_from text not null default 'members' check (voting_from in ('members','company')),
 add column votes_hidden boolean not null default false;
-- The backfill reads every Company's boards and lists as their owner: the policies' forcing is lifted inside the
-- migration's own transaction and put back before it ends (as 0021_aging_style_backfill.sql does), since with it on and no
-- Company set the update would see no row.
alter table plan_board.boards no force row level security;
alter table plan_board.lists no force row level security;
update plan_board.boards b set list_limits=true where exists(select 1 from plan_board.lists l where l.board_id=b.id and l.card_limit is not null);
alter table plan_board.lists force row level security;
alter table plan_board.boards force row level security;
