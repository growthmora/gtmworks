-- #3357, the cutover (ADR 0023): the two functions the previous release wrote a Task act through are taken away now that
-- this release's app and worker answer, so no signed-in session keeps a way to put a Task act in the Company's log. Their
-- names only, never a table: the functions left in their place are the server's alone (20270709033570_board_task_log_server_only.sql).
drop function public.log_board_task(uuid,text,uuid,text,text,uuid);
drop function public.log_task_deleted(uuid,text,text,text,uuid,uuid);
