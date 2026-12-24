file: `plan-board-new-look.spec.ts`
promise: The Plan board's board and its six views in gtmworks's new look (#3702, spec #3698, design-reference-layout), in the Work page's Plan tab, in English, each control found by its role and name:
promise, on a computer the board's head is the Work page's one 44 px row with the Plan and Kanban tabs, the board's tools, Create and the bell, gtmworks's own head row and the Add-on's top bar not drawn, the Views button saying the view shown, and ⌘K inside the board opening gtmworks's search;
promise, the filter kept in the address is said "Showing n of m cards" with Clear in the Board, Table, Calendar, Timeline and Dashboard views, the Timeline and the Dashboard drawing only what it shows, and Clear leaving the address;
promise, `@` on a card under the pointer opens its comment box with a mention begun, and a face of the head opens its person's card (their role here, View profile);
promise, a list's foot makes a card from one of the board's templates in that list, a card front counts its unread notifications, and the eye says the board is watched;
promise, the Card templates menu at a list's foot closes with Escape, the keyboard back on its button, and on a press outside it that still does its own work, and a list's actions, a card's quick edit, the board switcher, the filter or a composer opened after it, by a press or a key, leaves no second menu (#4790);
promise, a card dragged by the mouse to the board's edge scrolls the board;
promise, a phone pages the board's lists from chips under the head, the Work page's tabs being gtmworks's own there;
promise, and a Company Viewer is told their next step under the head, on a computer and on a phone, and in the card's comments.
runtime: 80 s
also guarded by: plan-board-board.spec.ts and plan-board-filter.spec.ts (the board and its filter as they were), layout-walk.spec.ts and role-check.spec.ts (the board's walk and role check)
decision: new (#3702)
decision, extended (#4790)

## Cases

| `plan-board-new-look.spec.ts` "in the Work page the board's head is the page's one row: the Plan and Kanban tabs, the board's tools, Create and ⌘K for gtmworks's search" | stays | New (#3702): the head drawn as one row in the real Work page's frame, gtmworks's own head hidden by the frame's CSS, and ⌘K crossing the frame to gtmworks's search, only a real browser shows. |
| `plan-board-new-look.spec.ts` "the filter is kept in the address and said as “Showing n of m cards” with Clear in all six views" | stays | New (#3702): the filter read from the address and applied in each view's drawing, and Clear writing the address again, through the real page. |
| `plan-board-new-look.spec.ts` "@ on a card under the pointer opens its comment box with a mention begun; a face opens its person's card" | stays | New (#3702): the key the keyboard types under the real pointer, and the member's card placed under its face. |
| `plan-board-new-look.spec.ts` "a list's foot makes a card from one of the board's templates, in that list; a card front counts its unread notifications; the watching eye" | stays | New (#3702): a template picked at a list's foot opens Create card from template with that list chosen, an unread notification of another Member's comment is counted on its card front, and the eye shows the board watched. |
| `plan-board-new-look.spec.ts` "the Card templates menu at a list's foot closes with Escape, on its button, and on a press outside it, and another menu or a card's quick edit lets it go" | stays | New (#4790): where the focus lands after Escape, and a press on Add a card under a full list whose foot moves as the menu goes, are the real browser's. |
| `plan-board-new-look.spec.ts` "a card dragged by the mouse to the board's edge scrolls the board" | stays | New (#3702): the edge scroll is the real pointer's drag over the real board's scroll. |
| `plan-board-new-look.spec.ts` "a phone pages the board's lists from chips under the head" | stays | New (#3702): a tap on a chip scrolls its list into the phone's view and marks it current. |
| `plan-board-new-look.spec.ts` "a person who cannot change the board is told their next step, on a computer and on a phone, comments included, and one the board rules let change it is not told to join" | stays | New (#3702, CRITIQUE Fix 7 and Fix 10): the refusal names the next step under the head at both sizes and in the comments. |
