-- #3704: a workspace export may be a ZIP archive, its JSON and every attached file (Include attachments,
-- design-reference-layout: Export), beside the CSV and JSON of 0030_workspace_states.sql.
alter table plan_board.workspace_exports drop constraint workspace_exports_format_check;
alter table plan_board.workspace_exports add constraint workspace_exports_format_check check (format in ('csv','json','zip'));
