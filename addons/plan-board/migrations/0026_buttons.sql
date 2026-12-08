-- #1393: a board's buttons and reports (spec #1365 stories 79 to 81) are rules of the board (0023_automation.sql): a
-- button's trigger is `{kind:'button'}` and a report is one of a rule's actions, so the directory and the automation log
-- are one. A button runs as its maker when someone presses it, and the log names who pressed it.
alter table plan_board.rule_runs add column pressed_by uuid;
