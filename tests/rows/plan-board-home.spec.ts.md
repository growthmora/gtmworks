file: `plan-board-home.spec.ts`
promise: A person's own Plan board pages (#1395, spec #1365): Home, their cards and their activity, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate: a board opened, or a card's address, is the newest of the person's four recently viewed boards, a tile on a library photo carrying the photo's credit, and one they can no longer read (taken off a private board, or closed) leaves it; their cards are every open card they are a member of on a board they read, sorted by due date or by board and filtered by keyword, board, status, dates and activity, a bad filter refused; their activity is what they did on the boards they read, newest first and in pages before an entry, an Admin-only entry only where they are Admin; someone with no person at the gate has none of these pages, and a Member has theirs.
promise: In the browser, in English and in Arabic right to left: in gtmworks's dark theme with the browser light, a Member finds their recently viewed and starred boards on Home with their backgrounds, filters and sorts their cards, turns on colour-blind friendly mode from gtmworks's Settings › Your account (#3420) and sees it on their cards and a board, finds Your account among their pages, and reads their activity with where each entry was.
promise: Through the gate: Home's feed holds the cards due next the person reads, theirs first, never a card of a board they do not read; a template's category is its Admins' from the list, the gallery filters by it, and a person's dismissal of Most popular templates is their own; the workspace export is an Administrator's alone, every board they read as CSV and JSON, every one listed with who and when, however many; Create Workspace is the install owner's alone; Company views filter by due date and completed cards. In the browser, in English light and Arabic right to left dark, an Administrator reads the feed, files and filters a template, puts Most popular templates away and back, exports the workspace and reads Create Workspace (#2458).
promise: The person's cards, their activity and Company views are checked once each has said it settled (`tests/settled.ts`, #2890).
promise: The boards page says in one line what the Plan board is for, in English and in Egyptian Arabic (#2940).
runtime: 45 s
also guarded by: plan-board-addon.test.mjs (the page scripts' words)
also guarded by, plan-board-board.spec.ts (the Company's boards on Home)
decision: new (#1395)
decision, extended (#2583)
decision, extended (#2458)
decision, extended (#2890)
decision, extended (#2940)

## Cases
| `plan-board-home.spec.ts` "through the gate, Home's recently viewed boards, a person's cards and their activity show only what they may see (#1395)" | stays | Who reads which board, a card's members and the activity are the Add-on's schema on the real database, read through the gate's person and Role. |
| `plan-board-home.spec.ts` "a visitor has no pages of their own, and a Member has theirs (#1395)" | stays | Whether a request carries a person is the gate's, read from gtmworks's session on the real database. |
| `plan-board-home.spec.ts` "a Member finds their boards on Home, their cards with their filters and their activity, on the dark page even where the device is light, and in colour-blind friendly mode (#1395)" | stays | gtmworks's theme setting, the frame, the page's address and the computed colours are the browser's, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-home.spec.ts` "a Member finds their boards on Home, their cards with their filters and their activity, in gtmworks's theme and colour-blind friendly mode, in Arabic (#1395)" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `plan-board-home.spec.ts` "through the gate, Home's feed, template categories and dismissal, the workspace export, Create Workspace and Company views' due filters keep to what each person may (#2458)" | stays | Who reads a board, a Role, and the install owner come through the gate from the real database. |
| `plan-board-home.spec.ts` "an Administrator reads Home's feed, files and filters templates, puts Most popular templates away and back, exports the workspace and reads Create Workspace (#2458)" | stays | Navigation in the frame, a file saved, popovers and the colour scheme are the browser's. |
