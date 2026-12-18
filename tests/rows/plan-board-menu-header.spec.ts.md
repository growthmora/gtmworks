file: `plan-board-menu-header.spec.ts`
promise: Through gtmworks's gate, a Member and a Viewer report a board, a bad report is refused and writes nothing, and only the Company's Administrators read the reports and mark one handled, kept under their name; nothing is mailed (#2450).
promise: The report queue lists the open reports before the handled ones, 50 a page, and links the older ones, so none is out of reach; a cursor that names no report is the missing page (#2450).
promise: With List Limits off no card limit is set and each list keeps its own for when it is on again; only a board's Admin turns it on or off (#2449).
promise: Voting's settings let the board's members and the Company's Administrators, or any Member who reads the board, vote, never a Viewer, and say whether votes are hidden; a person narrowed out of voting still takes back their vote (#2449).
promise: With Voting's Hide votes on, a person who has not voted reads no voters of a card from a board read or a vote's answer, and every voter once they vote; off, everyone reads them all (#2825).
promise: Recent cards are the person's own opened cards, newest first, leave a card once they no longer read it, and keep a card moved to another board after the board it left is deleted (#2451).
promise: Create board with AI is refused to a Viewer, waits one at a time, offers the main Agent's proposal to the person alone, and makes the board under their name with its lists and cards; a failed Run and one with nothing to propose say so and make nothing (#2451).
promise: In the browser, in English and in Arabic, the board menu's Stickers panel places a sticker dragged onto a card's front and one held and placed with the keyboard, the same record the card reads, and a Viewer places none (#2448).
promise: In the browser, Report abuse sends a report the Company's Administrator reads and marks handled inside gtmworks (#2450).
promise: In the browser, Power-Ups' outside services link to Connect apps and List Limits draws a limit only while on (#2449).
promise: In the browser, the apps switcher, What's new in the person's language, the information menu's tips and pages, the account menu's name, the person's own pages and gtmworks's Settings (Your profile, Your account; #3420), Recent cards in Search, Create board with AI made by the person and not offered to a Viewer, and Log out to gtmworks's sign-in (#2451).
promise: Each menu opens under its button and stays inside the window, never over the top bar however long it is, and the Power-Ups row and directory are drawn, in light and dark, at 1440 and 390 wide (#2449, #2451).
promise: The Viewer's Create menu is checked for Create board with AI only once its button is wired and its popover is open (#3074).
runtime: 160 s
also guarded by: plan-board-erase.spec.ts (the reports and card views erased with the Company's data)
decision: new (#2448, #2449, #2450, #2451)
decision, extended (#2825)
decision, extended (#3074)

## Cases
| `plan-board-menu-header.spec.ts` "through the gate: reports reach the Administrators alone, List Limits and Voting follow their Power-Up settings, Recent cards are the person's own, and a board the main Agent proposes is made by the person" | stays | Who reads a report, who votes and which cards are recent are decided by the gate's Role and the database's rows, and the board act runs through the worker and the Engine's tools: only the running stack shows them. |
| `plan-board-menu-header.spec.ts` "a person uses the board menu's Stickers, Report abuse and Power-Ups and the top bar's menus" | stays | Dragging onto a card, the keyboard's hold-and-place, the menus' links and Log out's sign-in are a browser's: only the running page shows them. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-menu-header.spec.ts` "a person uses the board menu's Stickers, Report abuse and Power-Ups and the top bar's menus, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-menu-header.spec.ts` "a person uses the board menu's Stickers, Report abuse and Power-Ups and the top bar's menus" keeps the proof. |
| `plan-board-menu-header.spec.ts` "the new menus and panels on the dark page, wide and narrow" | stays | Where a menu stands in the window at each width and theme is the browser's layout: only the running page shows it. Since #3700 one English, dark test (ADR 0070). |
