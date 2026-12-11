file: `plan-board-home.spec.ts`
promise: A person's own Plan board pages (#1395, spec #1365): Home, their cards, their activity and their settings, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate: a board opened, or a card's address, is the newest of the person's four recently viewed boards, a tile on a library photo carrying the photo's credit, and one they can no longer read (taken off a private board, or closed) leaves it; their cards are every open card they are a member of on a board they read, sorted by due date or by board and filtered by keyword, board, status, dates and activity, a bad filter refused; their activity is what they did on the boards they read, newest first and in pages before an entry, an Admin-only entry only where they are Admin; someone with no person at the gate has none of these pages, and a Member has theirs.
promise: In the browser, in English and in Arabic right to left: in gtmworks's dark theme with the browser light, a Member finds their recently viewed and starred boards on Home with their backgrounds, filters and sorts their cards, turns on colour-blind friendly mode from Settings › Accessibility and sees it on a board, and reads their activity with where each entry was.
runtime: 45 s
also guarded by: plan-board-addon.test.mjs (the page scripts' words)
also guarded by, plan-board-board.spec.ts (the Company's boards on Home)
decision: new (#1395)
decision, extended (#2583)

## Cases
| `plan-board-home.spec.ts` "through the gate, Home's recently viewed boards, a person's cards and their activity show only what they may see (#1395)" | stays | Who reads which board, a card's members and the activity are the Add-on's schema on the real database, read through the gate's person and Role. |
| `plan-board-home.spec.ts` "a visitor has no pages of their own, and a Member has theirs (#1395)" | stays | Whether a request carries a person is the gate's, read from gtmworks's session on the real database. |
| `plan-board-home.spec.ts` "a Member finds their boards on Home, their cards with their filters and their activity, in gtmworks's theme and colour-blind friendly mode, in English (#1395)" | stays | gtmworks's theme setting, the frame, the page's address and the computed colours are the browser's, through the gate. |
| `plan-board-home.spec.ts` "a Member finds their boards on Home, their cards with their filters and their activity, in gtmworks's theme and colour-blind friendly mode, in Arabic (#1395)" | stays | As above, right to left. |
