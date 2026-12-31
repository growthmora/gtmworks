file: `plan-board-phones.spec.ts`
promise: The Plan board on a phone (#1397, spec #1365)
promise, in a phone's browser (an Android phone's screen, touch and browser) driven by the browser's own touch events.
promise: The page offers its own web app manifest, in the person's language, named as gtmworks names the Plan board, which opens full screen on the Company's boards (its Home) and holds every card's address; every screen fits the phone's width (Home, a board, its menu, Share and filter, a list's menu, an open card and its Dates and Labels popovers, the Table, the Calendar, the person's cards and activity, the search, the bell, and the Owner's guests and import pages)
promise, and a panel over the board shows nothing of the board's head through it; the keyboard's hint is not offered to a finger.
promise: A list's menu and the panel an act of it opens give a finger 44 px at every act.
promise: A swipe scrolls the board and moves nothing; a finger held still picks up a Plan card and carries it to a list off the screen, the board scrolling at its side, a list by its head back to the board's start, a checklist's item above another, a checklist by its head above another, and a calendar's card to another day, each saved.
promise: The bell offers notifications for this phone; allowed, the phone is the person's, in their language, a push (headless Chromium has no push service: the subscription's endpoint is a stand-in and the push is handed to the worker by the browser's own debugging protocol) is shown by the Plan board's worker with its card's address, which is inside the installed app's scope, and turned off it is no longer theirs; opening the card when it is clicked is `plan-board-notifications.test.mjs`'s (the service worker's notificationclick).
promise: Every act of a window opened over a page is a finger's 44 px: the notifications, a new Task, the tiles of Numbers, a new board, a board made with AI and the information menu.
promise: In English and in Arabic right to left.
promise: A view's Close, the Table's handles, boxes and headings, the Calendar's and Timeline's ticks, a tile's menu and a card's pencil each give a finger 44 px, none covering another's, and a checklist's item stays inside its day of the month.
runtime: 2.5 min
also guarded by: plan-board-board.spec.ts (dragging with a mouse)
also guarded by, plan-board-views.spec.ts (the views with a mouse)
also guarded by, plan-board-checklists.spec.ts (reordering with the browser's drag)
also guarded by, plan-board-notifications.spec.ts (desktop notifications)
decision: new (#1397)

## Cases
| `plan-board-phones.spec.ts` "on a phone a Member installs the Plan board, uses every screen with a finger, drags cards, lists, items and dates, and gets its notifications" | stays | Touch, a phone's screen, a long press, the page's scroll and the browser's push are the browser's own, through the gate on the real database. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-phones.spec.ts` "on a phone a Member installs the Plan board, uses every screen with a finger, drags cards, lists, items and dates, and gets its notifications, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-phones.spec.ts` "on a phone a Member installs the Plan board, uses every screen with a finger, drags cards, lists, items and dates, and gets its notifications" keeps the proof. |
| `plan-board-phones.spec.ts` "on a phone every act of a menu or a window opened over a page is a finger's height" | stays | What a finger can press is a measure of the drawn page, its stylesheets in their order and the space drawn around a control: the browser alone knows it. |
| `plan-board-phones.spec.ts` "on a phone the Owner's guests and import pages fit the screen" | stays | The pages only the Owner reaches, from Home's links with a finger, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-phones.spec.ts` "on a phone the Owner's guests and import pages fit the screen, in Arabic" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-phones.spec.ts` "on a phone the Owner's guests and import pages fit the screen" keeps the proof. |
| `plan-board-phones.spec.ts` "on a phone one finger carries at a time: a sticker pressed by another leaves a carried card alone, a card held while a sticker moves is not picked up, a second finger on a sticker or a Table row moves nothing" | stays | Two fingers on the screen at once are the browser's own touch points: one carry's end must not cut short the other's, through the gate on the real database. |
| `plan-board-phones.spec.ts` "on a phone a checklist held still by its head is carried although another person changes the open card while the finger is held (#2546)" | stays | A browser cancels a touch whose pressed part was removed during the hold, and the open card's own scroll on a phone: only a real touch (CDP) through the gate shows either. |
| `plan-board-phones.spec.ts` "on a phone the views' Close, the Table's boxes and headings, the Calendar's and Timeline's ticks, a tile's menu and a card's pencil each give a finger 44 px of its own" | stays | What a finger reaches is where the drawn page's targets lie over each other, which the browser alone knows: a hit test from each control's middle. |
