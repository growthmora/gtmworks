file: `plan-board-list-menu.spec.ts`
promise: A Plan board list's menu (#1380, spec #1365 stories 27 and 28)
promise, with the Add-on on each lane's database through its own role.
promise: At the Add-on's HTTP interface through gtmworks's gate, as a signed-in Contributor: a list's colour, collapse, pin, card limit and watch are set and read back as recorded (a pinned list first on its board; watching each person's own)
promise; a list's cards sorted by name, by due date (the cards with none last) and by the date made, newest and oldest first, and a sort that moves nothing writes nothing; a list copied right after itself with its cards in order, its colour and its card limit; all of a list's cards moved to the end of another; its complete cards archived, then all the rest; a list moved to another board of the Company with its cards, which then move on that board; each act an activity entry with its author and its values before and after, a copied card's naming the card it was copied from, and a move to another board on both boards.
promise, Arabic names in the order they are read, with a hamza or without;
promise: Refused, leaving no activity: a colour not offered, a flag that is not true or false, a card limit outside 1 to 5000, two changes at once, a board that is not the Company's, a copy without a name, moving cards to the same list, an archived list or another board's, an unknown sort or archive; every act on an archived list (404)
promise; every act of a Viewer (403)
promise; every act of another Company's Member, nor a list of theirs moved onto this Company's board; an act asked from a board the list is no longer on (409).
promise: A list is not moved between a board an Administrator asked to delete and one that stays, either way (409)
promise, and the Add-on then deletes only the board asked for.
promise: In the browser, in English and in Arabic right to left: a Member sorts a list, copies it, moves all its cards, sets a card limit that the list shows and warns about when passed (and the status line when a card passes it)
promise, colours, watches and pins a list (first on the board, on the right in Arabic)
promise, collapses it to a strip, opens and collapses it again, archives the completed cards and then all the cards of a list, moves a list to another board and another on its own; after a reload each is as it was left, and the other board has the moved list.
promise: A list dragged toward the board's start stays after the pinned lists, and a pinned list is dragged among them.
promise: A pinned list stands right after a collapsed pinned one; a Viewer opens a collapsed list for themselves alone, writing nothing.
promise: Made by someone else (a Member of both boards, #1370)
promise, a pin reaches an open board and the pinned list stays first through later changes, and a list moved to another board leaves it.
promise: A bulk archive the store makes only in part, a card moved in another tab first, reads the board again and leaves that card where the store has it, not among Archived items; Archived items open meanwhile is read again once the archive is saved (#1818).
promise: A list's card limit is set once its board has the List Limits Power-Up on (#2449).
runtime: 60 s
also guarded by: plan-board-board.spec.ts (the board's lists and Plan cards)
also guarded by, plan-board-addon.test.mjs (every act refused to a Viewer before the board is asked)
decision: new (#1380)
decision, extended (#1370, #1818)
decision, extended (#2449)

## Cases
| `plan-board-list-menu.spec.ts` "through the gate, every act of the list menu is made and is an activity entry with its before and after" | stays | The gate passes who the person is from the real sign-in; the Add-on writes in its own schema of the real database, whose foreign key carries a moved list's cards to their new board. |
| `plan-board-list-menu.spec.ts` "through the gate, a list menu act that cannot be made is refused and leaves no activity" | stays | A Viewer's Role and another Company's membership come from the gate's read of the real database on each request. |
| `plan-board-list-menu.spec.ts` "a list does not cross between a board an Administrator asked to delete and a board that stays" | stays | The waiting request is in gtmworks's table and the Add-on's own worker deletes the boards, both in the real database. |
| `plan-board-list-menu.spec.ts` "a Member uses every act of a list's menu and sees each as it was recorded" | stays | The menu, its panels, the sticky pinned list and the collapsed strip are the browser's focus and layout. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-list-menu.spec.ts` "a Member uses every act of a list's menu and sees each as it was recorded, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-list-menu.spec.ts` "a Member uses every act of a list's menu and sees each as it was recorded" keeps the proof. |
| `plan-board-list-menu.spec.ts` "a list dragged toward the board's start stays after the pinned ones, and a pinned one moves among them" | stays | Dragging is the browser's pointer and layout, with the pinned lists held in view. |
| `plan-board-list-menu.spec.ts` "a Viewer opens a collapsed list for themselves alone, and pinned lists stand side by side as wide as they are drawn" | stays | The pinned lists' offsets are the browser's layout; the Viewer's Role reaches the page through the gate. |
| `plan-board-list-menu.spec.ts` "a list menu act made by someone else reaches an open board: a pinned list stays first, and a list moved away leaves" | stays | The change reaches the open page on the board's socket through gtmworks's web server. |
| `plan-board-list-menu.spec.ts` "a bulk archive whose card moved away in another tab first reads the board again and leaves the card where the store has it" | stays | The other tab's move is held at the page's socket while the archive is saved, and the page's read again is the browser's network: only a real page shows whether it puts the card back where the store has it. |
| `plan-board-list-menu.spec.ts` "Archived items open during a bulk archive shows the cards it archived once it is saved" | stays | The panel reading again by itself once the own archive is saved is the page's own state in a real browser: the row's cards, the panel's read and the socket's own changes are all needed to show it. |
| `plan-board-list-menu.spec.ts` "a list moved from its menu beside a list whose add is then refused is saved among the saved lists, in the order the person made (#1908)" | stays | A list added on the page and moved from its menu while the add's answer is held back at the browser and refused there, and the page's write queue that works the move out when its turn comes. |
