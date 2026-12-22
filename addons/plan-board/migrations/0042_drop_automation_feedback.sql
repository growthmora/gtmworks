-- #4104: the Automation panel's "Send feedback" goes, replaced by Screen notes. Its table is dropped only while it holds
-- no row, so no install loses words silently.
do $$
begin
 if exists(select 1 from plan_board.automation_feedback) then
  raise exception 'automation_feedback still holds rows: % row(s). Export or delete them before dropping the table.', (select count(*) from plan_board.automation_feedback);
 end if;
end $$;
drop table plan_board.automation_feedback;
