file: `kanban-new-card.spec.ts`
promise: New Task with every field Hermes asks, over the fake Engine (spec #2118, #2157): "+" on Triage opens the form with the Agent field as the specifier, and a Task with a title, an Agent, a priority, skills, a git worktree and its path, a parent Task and goal mode with a turn limit reaches the Engine's task exactly as Hermes's form sends it, appears in Triage and shows every field in its window; "+" is on every column and a Task made from Ready lands in Ready; the Agent menu offers only the Agents the maker sees and nobody of the Company's people; the Business line offers only the Company's lines and refuses a typed one; a Viewer has no "+" and is refused the write on the server, with nothing made on the Engine, and another Company's board is not found; New task opened by its address is not in the server's answer and its button cannot be pressed until the page's script runs, so a title, a priority and skills typed at once are kept (#1251)
promise; giving a Task to an Agent starts it, and a Member and an unseen Agent are no Assignee; a row whose task is gone stays through a page read and is forgotten by the slow drift check, and the Engine's delete is never asked for.
promise: On a phone, one column wide, the Task just made is brought into view in the column the Engine put it in, and a form opened from a column a new Task does not go to names none.
runtime: 30 s
also guarded by: company-board-cards.test.mjs (New Task's fields and refusals on the server)
also guarded by, components/new-card.test.tsx (the dialog)
also guarded by, company-board.test.mjs (the board's read)
also guarded by, supabase/tests/kanban_cards.sql (the row's policies)
also guarded by, route-permissions.test.mjs (the route's Roles)
decision: new (#2157)

## Cases

| `kanban-new-card.spec.ts` "an Owner's "+" on Triage makes a triage Task with every field Hermes asks, its parent linked, and its window shows them" | stays | Added with #2157. The field list Hermes's create form sends, the Engine's task holding each one, the parent link, and the Task window reading them back. |
| `kanban-new-card.spec.ts` ""+" is on every column, and a Task made from Ready lands in Ready, worked by nobody" | stays | Added with #2157. Hermes's own "+" on every column, and the Engine's initial state: ready from a column that is not Triage. |
| `kanban-new-card.spec.ts` "the Agent menu offers only the Agents the maker sees, and none of the Company's people" | stays | Added with #2157. The contributor's menu against the Owner's, over one Agent hidden from the reader. |
| `kanban-new-card.spec.ts` "the Business line offers only the Company's lines, and a line that is gone is refused" | stays | Added with #2157; #1161's line choice kept on the new form. |
| `kanban-new-card.spec.ts` "a Viewer has no "+" and is refused the write on the server, with nothing made on the Engine; another Company is not found" | stays | Added with #836, extended by #2157 for every column's "+". |
| `kanban-new-card.spec.ts` "New task cannot be opened or typed in before the page is ready, and what is typed at once is kept" | stays | Added with #1251. The page's scripts held: the whole server answer holds no form and a disabled button; only the built app shows the server's answer before its script runs. |
| `kanban-new-card.spec.ts` "a Manager makes a Task for nobody: it waits in Ready, worked by nobody" | stays | Added with #836. The third Role that makes Tasks, and a Task with no Agent. |
| `kanban-new-card.spec.ts` "giving a Task to an Agent starts it; nobody may give one to a Member, and no Agent the reader does not see" | stays | Added with #836, rewritten by #2155: the route gives a Task to an Agent only, and refuses a Member and an unseen Agent. |
| `kanban-new-card.spec.ts` "a row whose task is gone from the Engine stays through a page read and is forgotten by the slow drift check" | stays | Added with #836. ADR 0031 item 4: a page read removes nothing; the worker's pass does, on the lane's own database. |
| `kanban-new-card.spec.ts` "on a phone a Task made from another column is brought into view where it landed, and the form names no column it does not go to" | stays | New: the board's own scroll at a phone's width, with the Engine choosing the column. |
