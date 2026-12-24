file: `plan-board-filter.spec.ts`
promise: The board's filter and the search (#1390, spec #1365 stories 75 and 76)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate: the search finds cards by a word in their name, description, checklist items or comments, Arabic however its marks were written, and by every operator (`@`, `#`, `board:`, `list:`, `name:`, `description:`, `checklist:`, `comment:`, `has:`, `due:`, `created:`, `edited:`, `is:`, `sort:`, and `-` before one)
promise, boards by their name and `is:starred`, only on the boards the person reads (not another's private board, nor a closed one)
promise, with the search page's own filters (closed boards and archived cards, starred boards only, one board, last updated, descriptions, sort) and a filter it does not know refused, says back what it did not understand and refuses a search too long; someone with no person at the gate has no search; a person's recent boards are the five they opened latest and still read, a board they left or that was closed leaving them (#1866).
promise: In the browser, in English and in Arabic right to left: a Member filters a board by a keyword, cards assigned to them, a label, complete, overdue, no members and no labels, labels matched by Any or Exact match while each part narrows the others, more members and labels than fit in Select members or Select labels with their counts and no-match words (#1866)
promise, the filter's chip counting what is chosen and Clear all, the banner counting what is shown for a screen reader, each list's `m/n` count, and the nothing-found words; the filter is kept in the address through a reload and as a card opens and closes, and Clear filters shows every card; a card renamed out of the keyword or back into it follows at once (#1876)
promise, a collapsed list counts its matches, and Collapse lists with no matching cards closes only the empty lists on this page and writes no list's state (#1866)
promise; on another board a card dropped among hidden ones keeps its place after a reload, a mirror is found by the title it shows, and a due-date filter follows the time (#1878)
promise; they search from the box at the top, open the search page, find a board by name with Recent boards first (#1866)
promise, add an operator from its help, find an Arabic card, show closed boards and archived cards, narrow to starred boards, clear the page's filters, and open a card.
promise: A search says how many cards and boards there are in all, not how many it gave, and gives more boards than twenty.
runtime: 90 s
also guarded by: plan-board-filter.test.mjs and plan-board-search.test.mjs (the filter's and the search's rules alone)
decision: new (#1390, #1866)

## Cases
| `plan-board-filter.spec.ts` "through the gate, the search finds cards and boards with every operator, Arabic included, and only what the person may see (#1390)" | stays | Who reads which board, and every part of a card searched, are the Add-on's schema on the real database, read through the gate's person and Role. |
| `plan-board-filter.spec.ts` "someone with no person at the gate has no search, and a Member has theirs (#1390)" | stays | Whether a request carries a person is the gate's, read from gtmworks's session on the real database. |
| `plan-board-filter.spec.ts` "through the gate, a person's recent boards are the five they opened latest and still read (#1866)" | stays | The boards a person opened lately are plan_board.board_views on the real database behind the gate's person, and the five latest, their order and leaving the read are the read's. |
| `plan-board-filter.spec.ts` "a Member filters a board and searches their boards (#1390)" | stays | The frame's address, the page's focus and what is drawn are the browser's, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-filter.spec.ts` "a Member filters a board and searches their boards, in Arabic (#1390)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-filter.spec.ts` "a Member filters a board and searches their boards (#1390)" keeps the proof. |
| `plan-board-filter.spec.ts` "a Member's filter keeps a dropped card's place, finds a mirror by its title and follows the time (#1878)" | stays | A drag, the board's saved order, a mirror's live title and the page's clock are the browser's and the Add-on's, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-filter.spec.ts` "a Member's filter keeps a dropped card's place, finds a mirror by its title and follows the time, in Arabic (#1878)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-filter.spec.ts` "a Member's filter keeps a dropped card's place, finds a mirror by its title and follows the time (#1878)" keeps the proof. |
| `plan-board-filter.spec.ts` "a person, a board and an archived card are found however their Arabic was typed" | stays | My cards and the archive are searched by the real database, and the @ and the board finder by the page in its frame. |
