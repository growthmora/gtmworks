file: `board-tabs.spec.ts`
promise: A Plan board, a Kanban board and a whiteboard each get one tab, whichever door they are opened by: a list, Work, the search box, a link, a notification or another board, inside the Plan board's frame too; Back, Forward and a reload keep the right one marked, and a chat and a board are one press apart from any page (#5171).
promise: Two Kanban boards are two tabs, each its own after a reload and in two windows, and a copied link opens its board, for a person who signs in on the way too (#5171).
promise: The strip's keys work inside the Plan board's frame, on a whiteboard's canvas and on an Arabic keyboard, and type into nothing (#5171).
promise: A whiteboard comes back at the place and zoom it was left at, and a board left by its tab loses nothing that was being saved (#5171).
promise: A renamed board is renamed on its tab; one closed, archived or made private loses it; a failed read takes none away; and the Plan board off hides its tabs until it is on (#5171).
promise: The strip is as high from the first frame of every page as after its names are read, with the page and Lead's dock under it, and below 768 px there is none (#5171).
runtime: 1.8 min
also guarded by: components/chat-tabs.test.tsx (each state of a tab), chat-tabs.test.mjs (the list), tab-boards.test.mjs (the names)
decision: new (#5171)

## Cases

| `board-tabs.spec.ts` "each kind of board is one tab whichever door it is opened by, and Back, Forward and a reload keep the right one marked" | stays | New (#5171): the Plan board's frame, the router and the Kanban page's own address meet only in the running app. |
| `board-tabs.spec.ts` "two Kanban boards are two tabs, each its own after a reload and in two windows at once, and a copied link opens its board" | stays | New (#5171): two windows of one browser share what it stores. |
| `board-tabs.spec.ts` "the strip's keys work in the Plan board's frame and on a whiteboard, on an Arabic keyboard too, and type into nothing" | stays | New (#5171): the Add-on's own page and the canvas take keys of their own. |
| `board-tabs.spec.ts` "a whiteboard comes back where it was left, and a board left by its tab loses nothing that was being saved" | stays | New (#5171): a write of the Plan board's is held back as its tab is left. |
| `board-tabs.spec.ts` "a board renamed is renamed on its tab; one closed, archived or made private loses it; and the Plan board off hides its tabs until it is on" | stays | New (#5171): what the two databases and the Engine say reaches the tabs of another person. |
| `board-tabs.spec.ts` "closing the last tab on a board goes to its kind's list; the strip is above every page from its first frame and moves nothing, and a narrow page has none" | stays | New (#5171): its height is read at each frame while the names are held back. |
