-- #5243: an Agent that reads a whiteboard for a person reads what came of its Tasks as that person may read them.
-- A Task with no Agent is shown by who made it (lib/company-board.mjs shownWithoutAgent), which is on its row here. The page reads the row in
-- its reader's own session. An Agent's call comes from the server alone (lib/whiteboards/agent.mjs), which was refused the row, so each such Task
-- was told as one that could not be read. The server reads the four columns that read asks for, of the Company it names, and no more: it writes
-- none of them, and what a person's session may do has not changed. The version before this one never asks for them.
grant select (company_id,board,task_id,made_by) on public.kanban_cards to service_role;
