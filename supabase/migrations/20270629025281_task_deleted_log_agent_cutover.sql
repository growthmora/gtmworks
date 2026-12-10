-- #2528: the five-argument log_task_deleted of #2161 goes, and only the one that names the Task's Agent stays.
--
-- A cutover (ADR 0023): the release an update replaces still calls the five-argument function while it serves, so it goes only once
-- this release's app and worker answer (20270629025280_task_deleted_log_agent.sql added the overload this release calls).
drop function public.log_task_deleted(uuid,text,text,text,uuid);
