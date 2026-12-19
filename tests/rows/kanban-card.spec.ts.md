file: `kanban-card.spec.ts`
promise: A Task on the Engine's own Kanban board opens in the approved Task window on the fake Engine (spec #831, #835, #2155): a click or Enter opens it over the board at `?card=<its id>`, which reloads and survives sign-in, and Escape and Close give the Task the keyboard back; the window is two columns over the board and full screen in one column on a phone; it reads the Task from the Engine: its description as Markdown with its to-do items ticked or not and their count, its Assignee and no line for a Company with no lines (#1158)
promise, the Task it waits for, which opens over the same board, Back returning to the Task it was opened from, and the Task waiting for it; a done Task's summary above the tabs; a Member who may write gives the open Task to an Agent or to nobody from its Assignee menu (#836's route)
promise, with no person and no "Assign to me" (#2155)
promise, and one an Agent is working keeps its Agent and the window says why; Comments under their authors with their time, Activity in words with the Agent of each event, each Run with its state and summary, and the Engine's worker log (#2158)
promise; a Viewer reads it with the Read only line and no control that writes, a Task of an Agent hidden from them, or of another Company, does not open; nothing the browser is sent names a profile, the Engine's address or its key; with the Engine stopped a tab keeps what it last read and says so, and a Task opened then draws what the board holds of it.
promise: An open Task follows the Engine live (#840): a comment added there shows in its window with no reload.
promise: A Run the provider's usage limit stopped reads so in its Runs and once in the Activity, never as Finished, and the Engine's error line is not drawn (#2794).
runtime: 40 s
also guarded by: company-card.test.mjs (the read through the handle)
also guarded by, card-description.test.mjs (the description's blocks)
also guarded by, route-permissions.test.mjs (the route's Role)
decision: new (#835)
decision; shortened (#2155)
decision; extended (#2158)
decision, extended (#2794)

## Cases

| `kanban-card.spec.ts` "a click or Enter opens a Card over the board at an address that reloads; Escape and Close give the Card the keyboard back" | stays | Restored from `card-sheet.spec.ts` (#834 removed it with the old board's Cards): the address the Task window keeps, a reload that opens it again, and the keyboard back on the Task, which only a browser over the whole app shows. |
| `kanban-card.spec.ts` "the window opens as a side peek at the board's end, opens full with the details beside, and full screen in one column on a phone" | stays | Added with #835. The approved layout at both widths, measured from the drawn window; since #3705 the new layout's side peek, Open full and the phone. |
| `kanban-card.spec.ts` "the window reads the Card from the Engine: its description with its to-dos, its details, and what it waits for, which opens" | stays | Added with #835. The description drawn from the Engine's Markdown, the details, and a chip that opens the Task it waits for over the same board. |
| `kanban-card.spec.ts` "a done Card shows its summary above the tabs, and its comments, activity and Runs from the Engine" | stays | Added with #835. The summary's place, each tab's rows as drawn, and the tabs moved between by the keyboard. |
| `kanban-card.spec.ts` "a Run the provider's usage limit stopped reads so in its Runs and once in the Activity, never as Finished" | stays | Added with #2794 (fault class L): the Engine's `rate_limited` Run and event in the window's own words, its per-tick cooldown and its error line left out. |
| `kanban-card.spec.ts` "a Viewer opens the window and is offered nothing that writes; a Card of an Agent hidden from them, or of another Company, does not open" | stays | Added with #835. Permissions through the server: the Viewer's window, a hidden Agent's Task refused on the page and on the route, and another Company's closed. |
| `kanban-card.spec.ts` "nothing the browser is sent for a Card names a profile, the Engine's address or its key, and a malformed read is refused" | stays | Added with #835. Everything the browser got while the window read, and the route's refusals. |
| `kanban-card.spec.ts` "a tab the Engine stops answering for keeps what it last read, and the rest of the window still draws" | stays | Added with #835. The last good read kept in the browser while the Engine refuses the Task's read, and a window opened then. |
| `kanban-card.spec.ts` "an open Card follows the Engine live: a comment added there shows in its window, with no reload" | stays | Added with #835 on #840's live board stream: a comment written on the Engine reaches an open Task window through gtmworks's own socket, which only the whole app over the wire fake shows. |
| `kanban-card.spec.ts` "a Member who may write gives an open Task to an Agent or to nobody from its Assignee menu, and no person is offered" | stays | Added with #835 on #836's Assignee route, rewritten by #2155 from "gives an open Card to a Member, to themselves, to an Agent or to nobody": the menu offers the Agents and nobody, never a person, and a busy Task's refusal in the window. |
