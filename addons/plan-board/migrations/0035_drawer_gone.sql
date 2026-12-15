-- #3420 (spec #3413, vault decision 0201 item 5): the Drawer, the Planner and the split screen leave the Plan board. A
-- person's Drawer was a board of one list that named its owner (0016_drawer_planner.sql); every Drawer that holds a Plan
-- card, open or archived, becomes a private board of its owner's named "From my Drawer", its owner its Admin, so each of
-- its cards stays on a board its owner reads, with its lists, labels, comments, files and activity as they were. So does a
-- Drawer with no card that waits on an AI act other than a board's (a card the main Agent makes from an image, #1385):
-- its proposal and its image stay the person's to decide, and the gtmworks worker's record of it keeps its act. A Drawer
-- with neither goes, and nothing of it is a file in storage. The address that mailed cards into a Drawer ends with it: a
-- board's own address is the only one left (store/email.mjs). Then the Drawer's column, Focus time, the split screen's
-- saved layout and the Planner's weekend choice are dropped; Omar approved the deletion (0201 item 5).
--
-- The Add-on runs this as its own role, whose tables' policies show no Company's rows to a transaction that names none,
-- as this one: the policies are lifted for these statements alone, as 0005_board_members.sql lifted the boards'.
-- Create board with AI (#2451) was asked on the person's Drawer: a board act now names no board, there being none yet
-- (supabase/migrations/20270714034200_plan_board_board_act_no_drawer.sql), and one asked on a Drawer that goes keeps its
-- proposal, as one asked on a Drawer that stays keeps the board it named.
alter table plan_board.agent_acts alter column board_id drop not null;
alter table plan_board.agent_acts add constraint agent_acts_board check (board_id is not null or act='board');
alter table plan_board.agent_acts no force row level security;
alter table plan_board.boards no force row level security;
alter table plan_board.cards no force row level security;
alter table plan_board.members no force row level security;
alter table plan_board.board_emails no force row level security;

update plan_board.agent_acts x set board_id=null from plan_board.boards b where x.board_id=b.id and b.drawer_of is not null and x.act='board'
 and not exists(select 1 from plan_board.cards c where c.board_id=b.id)
 and not exists(select 1 from plan_board.agent_acts y where y.board_id=b.id and y.act<>'board');
delete from plan_board.boards b where b.drawer_of is not null
 and not exists(select 1 from plan_board.cards c where c.board_id=b.id)
 and not exists(select 1 from plan_board.agent_acts x where x.board_id=b.id and x.act<>'board');
delete from plan_board.board_emails e using plan_board.boards b where e.board_id=b.id and b.drawer_of is not null;
insert into plan_board.members(company_id,board_id,person_id,role,added_by,added_at)
 select b.company_id,b.id,b.drawer_of,'admin',b.drawer_of,now() from plan_board.boards b where b.drawer_of is not null
 on conflict (board_id,person_id) do update set role='admin';
update plan_board.boards set name='From my Drawer',drawer_of=null where drawer_of is not null;

alter table plan_board.agent_acts force row level security;
alter table plan_board.boards force row level security;
alter table plan_board.cards force row level security;
alter table plan_board.members force row level security;
alter table plan_board.board_emails force row level security;

alter table plan_board.boards drop constraint boards_drawer_private;
drop index plan_board.boards_drawer;
alter table plan_board.boards drop column drawer_of;
drop table plan_board.focus_blocks;
alter table plan_board.person_settings
 drop column layout,
 drop column layout_at,
 drop column planner_weekends,
 drop column planner_weekends_at;
comment on table plan_board.person_settings is 'A person''s own choices on the Plan board: colour-blind mode (#1372), their keyboard shortcuts (#1841), their use of AI, whether a card''s AI acts are offered to them and the Agent their @ list offers first (#2584), and Home''s templates put away (#2458).';
