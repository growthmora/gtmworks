-- #452: agent_write made an idea, with its Agent, under the request key. It was dropped with the old board by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves the old board gone; this checks it is gone.
select json_build_object('agent_write_dropped',to_regprocedure('public.agent_write(uuid,text,text,text,bigint,jsonb)') is null);
