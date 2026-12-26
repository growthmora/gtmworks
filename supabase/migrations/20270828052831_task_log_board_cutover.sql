-- #5283, the cutover (ADR 0023): the two functions the previous release wrote a Task's row through, with no board, are taken
-- away now that this release's app answers. The ones left in their place are 20270828052830_task_log_board.sql's.
drop function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid);
drop function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text);
