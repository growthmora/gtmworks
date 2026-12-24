file: `plan-board-board-menu.spec.ts`
promise: A Plan board's menu (#1381, spec #1365 stories 17, 18, 20, 21 and 22)
promise, with the Add-on on each lane's database through its own role.
promise: At the Add-on's HTTP interface through gtmworks's gate: a board as made keeps what boards did before (Admins add members, Company Members read it only)
promise; its name and description changed by a Member, each an activity entry; who may comment (nobody, its Members, its Observers too, every Member of the Company, anyone signed in) read for its Admin, Member, Observer, a Company Viewer, a Company Member not on it and a Company Administrator; who may add members (Admins, or Members too, a Member adding and removing no Admin)
promise; Company editing (a Company Member not on a Company board changes it and joins it unasked, a Viewer stays an Observer, a private board stays its members', off it is read only again)
promise; the card front settings read by everyone; a setting set to what it is writes nothing; every change an entry with the names the Activity panel writes; the Comments tab reads comments alone.
promise: Refused, leaving no activity: a change by an Observer, a Viewer or someone not on the board, a setting or closing by a Member, a value not offered, Card aging's style set while it is off or set to off in Settings (#1386)
promise, two changes at once, an empty name, a description that is no text, deleting an open board or a Member deleting one, joining without Company editing (a Company Administrator too)
promise, a Viewer copying, a copy without a name or with cards not true or false, a star not true or false, a Member adding members when Admins alone may.
promise: A board starred by one person comes first in their boards alone; a Viewer stars and watches; a board copied with or without its cards by a Member of the Company who reads it (its open lists in order with what is set on them, its settings and description, nothing archived, its maker its Admin, each list and card naming what it was copied from)
promise, seen by whom its board is unless another audience is chosen (a private board's copy private)
promise; closed by its Admin it is read by everyone, changed by nobody, joined by nobody by its link (its page saying so) or by asking (a closed private board's page saying so, with no form)
promise, left by nobody, out of the boards and in the closed ones, reopened by its Admin alone, and once closed again deleted by its Admin with its lists, cards, activity and watchers.
promise: A board's archive read by an Observer and searched in any case; refused to an Observer, for an act not offered, a list deleted, nothing chosen or an id that is none; a card restored and one deleted, many at once, a card whose list is archived waiting for its list and coming back with it, deleting one already gone acting on nothing, each an activity entry.
promise: A list moved to a private board the reader does not read is named in this board's activity by what its entries recorded, never by its new names there.
promise: In the browser, in English and in Arabic right to left: an Admin renames the board in place, stars it (first and marked in the Boards switcher)
promise, saves its description in About (its Admins listed; what is typed, and its caret, kept while a card added by someone else is drawn, and once saved while the panel is drawn again, a description a Member changes after it shown)
promise, turns card counts on, the complete status off, and Card aging on from the board features panel (#1386) with its style set to wear and back to fade in Settings (a card nobody changed for three weeks fades into its list, its words as readable as a fresh card's)
promise, sets who may comment; a Member reads the settings and changes none; watches it; reads its activity in words and an empty Comments tab; searches the archive, restores a card, deletes one after its confirmation, chooses all and restores them together; copies the board without its cards and lands on the copy; closes it (its Member sees it closed, without the reopen)
promise, reopens it from the banner, closes it and deletes it after its confirmation, back on the boards.
promise: A Company Member joins a board whose Company editing is on with one press, and as a Member of a board that lets its Members add members invites someone, offered Member and Observer alone.
promise: A new board's settings name who may vote and whether votes are hidden until one votes (#2449).
promise: The board's Activity is checked once its list has said it settled (`tests/settled.ts`, #2890).
promise: Archived items go past the first thousand cards, each once, saying how many are shown, and an act on more than a thousand reaches them all.
runtime: 60 s
also guarded by: plan-board-roles.spec.ts (board roles)
also guarded by, plan-board-addon.test.mjs (who may comment and add members for every role)
decision: new (#1381)
decision, extended (#2449)
decision, extended (#2890)

## Cases
| `plan-board-board-menu.spec.ts` "through the gate, each board setting changes what every role may do, and a refused change leaves no activity" | stays | Each role comes from the gate's read of the real database on each request, and the settings are read in the same transaction that locks the board. |
| `plan-board-board-menu.spec.ts` "through the gate, a board is starred, watched, copied with or without its cards, closed, reopened and deleted once closed" | stays | A copy and a delete are statements on the real schema, whose foreign keys take a deleted board's lists, cards, activity and watchers. |
| `plan-board-board-menu.spec.ts` "through the gate, a board's archived items are searched, restored and deleted, one or many at once, each an activity entry" | stays | The search and the restore order are the real database's. |
| `plan-board-board-menu.spec.ts` "an Admin uses the board menu and sees each change as it was recorded" | stays | The drawer, its panels, the switcher and card aging's look are the browser's focus and layout. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-board-menu.spec.ts` "an Admin uses the board menu and sees each change as it was recorded, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-board-menu.spec.ts` "an Admin uses the board menu and sees each change as it was recorded" keeps the proof. |
| `plan-board-board-menu.spec.ts` "a copy whose Visibility was not chosen keeps the board private when its Admin makes it private while Copy is open (#1690)" | stays | The copy's audience is read from the real database under the board's lock through the gate, while another session changes the board. |
| `plan-board-board-menu.spec.ts` "while a board is being copied the panel says so, and a second press makes no second copy" | stays | The page, held at a copy that takes seconds, is pressed again and by Enter, and the real database holds one copy. |
| `plan-board-board-menu.spec.ts` "the archive shows, chooses and confirms only the current search's results (#1690)" | stays | The archived cards are the real board's through the gate, and the search's answer is held and delivered late by the browser's own routing. |
| `plan-board-board-menu.spec.ts` "a Member of the Company joins a board whose Company editing is on with one press, and its Members add members when it lets them" | stays | The Company Member's standing reaches the page through gtmworks's gate. |
| `plan-board-board-menu.spec.ts` "through the gate, a copied board keeps its labels, and each card copied with it keeps its dates, members and labels (#1683)" | stays | The copy is an Add-on write through gtmworks's gate, and what it keeps is read back through the gate as its people see it (#1683). |
| `plan-board-board-menu.spec.ts` "the archive goes past its first thousand cards, each once, and an act on more than that reaches them all" | stays | The cursor is the real database's, a thousand cards archived at one time told apart by their id, and the panel reads on, chooses and restores them as a person presses. |
