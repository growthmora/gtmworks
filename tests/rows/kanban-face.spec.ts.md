file: `kanban-face.spec.ts`
promise: A Task's face and the Kanban board's toolbar on the fake Engine (spec #2118, #2156): the face shows its warning badge, priority above 0, Business line, children done of all, "Needs an Agent", title, Agent's name and face, comment and link counts and age, and the Engine's amber or red border by its status and age; the attention strip lists the Tasks the Engine flags and opens one's window; search finds a Task by id, title or description; the Business line (from the Company's Skills) and Assignee filters offer only what the reader sees; "Running by Agent", Clear filters and Refresh work; "Start ready tasks" asks the Engine for one tick for a Member who may write, a Viewer has no button and the server refuses it; a phone keeps one row of tools with the same acts in its Filter menu; and every word is in Egyptian Arabic with the board read right to left.
promise; search also finds a Task by its result, its latest summary, its Agent or its Business line, and the header says what the board is for in one line with the Engine's `?` link to its Kanban docs, which a phone keeps without the line (#2941)
promise; with the Plan board Add-on on, the header says work for a Member goes on the Plan board with a link to it, in English and Arabic, and with it off says nothing more (#2984)
runtime: 60 s
also guarded by: board-face.test.mjs (the thresholds and the age words)
also guarded by, company-board.test.mjs (the face fields)
also guarded by, company-board-dispatch.test.mjs (the Role rule on the server)
decision: new (#2156)
decision, extended (#2941)
decision, extended (#2984)

## Cases

| `kanban-face.spec.ts` "a Task's face shows its warning, priority, line, progress, Agent, comments, links and age" | stays | Added with #2156. Each element as drawn from the Engine's own read, and what is zero not drawn: only the whole app over the wire fake shows the face. |
| `kanban-face.spec.ts` "a Task that sat too long gets the Engine's amber or red border, by its status and its age" | stays | Added with #2156. The border on the drawn card, its words for assistive technology and its different shadow; the thresholds themselves are in board-face.test.mjs. |
| `kanban-face.spec.ts` "the attention strip lists the Tasks the Engine flags, and its title opens the Task's window" | stays | Added with #2156. The strip's rows, Open into the window, Hide, the cross, and a search that never hides what needs attention. |
| `kanban-face.spec.ts` "search finds a Task by its id, its title or its description, and Clear filters brings everything back" | stays | Added with #2156. Search by each field, with an Assignee filter, and Clear filters putting back the search and the filters. |
| `kanban-face.spec.ts` "search reads a Task's result, its latest summary, its Agent and its Business line, as the Engine's own page does" | stays | Added with #2941. A word found only in the result, only in the latest Run's summary, in the Agent's name or in the line's name finds the Task, over the Engine's own board read: the fields reach the browser only through the whole app. |
| `kanban-face.spec.ts` "the header says what the board is for and links to the Engine's Kanban docs" | stays | Added with #2941. The one-line description and the `?` link beside the board switcher, its address, new tab and accessible name as drawn; on a phone the phone case checks the line gives way and the `?` stays. |
| `kanban-face.spec.ts` "the Business line and Agent filters read from the Company's Skills and the Agents the reader sees" | stays | Added with #2156. The lines from the Company's Skill, and a Viewer's menu without the Agent hidden from them, on two sessions. |
| `kanban-face.spec.ts` ""Running by Agent" groups the Running column by Agent, and unticked it is one list" | stays | Added with #2156. The Running column's lanes by Agent in name order, and only that column. |
| `kanban-face.spec.ts` "Refresh reads the board again, and Start ready tasks asks the Engine for one tick" | stays | Added with #2156. Refresh's request and the Engine's one tick that started the waiting Task of an Agent. |
| `kanban-face.spec.ts` "a Viewer has no Start ready tasks, and the server refuses it before the Engine is asked" | stays | Added with #2156. The missing button and the route's 403, 404 and cross-site refusals with no tick reaching the Engine. |
| `kanban-face.spec.ts` "on a phone the tools stay one row, and the Filter menu holds Running by Agent, Refresh and Start ready tasks" | stays | Added with #2156. The phone's one row and the Filter menu's acts, at 390 wide. |
| `kanban-face.spec.ts` "every word of the face and the toolbar is in Egyptian Arabic, and the board reads right to left" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `kanban-face.spec.ts` "with the Plan board on, the header says work for a Member goes there and links to it; with none it says nothing more" | stays | Added with #2984. The Add-on's row read by the page's server and the line drawn with and without it, in both languages. |
