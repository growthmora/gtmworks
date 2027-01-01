---
name: gtmworks plan-board-views part
description: "The Plan board's views (the switcher, Switch boards) and its labels: their tokens and components."
colors:
  # A label's ten hues, subtle, plain and bold, and the ink on each (Trello's measured accents).
  pb-acc-green-1: '#164B35'
  pb-acc-green-2: '#216E4E'
  pb-acc-green-3: '#4BCE97'
  pb-acc-green-t: '#BAF3DB'
  pb-acc-yellow-1: '#533F04'
  pb-acc-yellow-2: '#7F5F01'
  pb-acc-yellow-3: '#DDB30E'
  pb-acc-yellow-t: '#F5E989'
  pb-acc-orange-1: '#693200'
  pb-acc-orange-2: '#9E4C00'
  pb-acc-orange-3: '#FCA700'
  pb-acc-orange-t: '#FCE4A6'
  pb-acc-red-1: '#5D1F1A'
  pb-acc-red-2: '#AE2E24'
  pb-acc-red-3: '#F87168'
  pb-acc-red-t: '#FFD5D2'
  pb-acc-purple-1: '#48245D'
  pb-acc-purple-2: '#803FA5'
  pb-acc-purple-3: '#C97CF4'
  pb-acc-purple-t: '#EED7FC'
  pb-acc-blue-1: '#123263'
  pb-acc-blue-2: '#1558BC'
  pb-acc-blue-3: '#669DF1'
  pb-acc-blue-t: '#CFE1FD'
  pb-acc-sky-1: '#164555'
  pb-acc-sky-2: '#206A83'
  pb-acc-sky-3: '#6CC3E0'
  pb-acc-sky-t: '#C6EDFB'
  pb-acc-lime-1: '#37471F'
  pb-acc-lime-2: '#4C6B1F'
  pb-acc-lime-3: '#94C748'
  pb-acc-lime-t: '#D3F1A7'
  pb-acc-pink-1: '#50253F'
  pb-acc-pink-2: '#943D73'
  pb-acc-pink-3: '#E774BB'
  pb-acc-pink-t: '#FDD0EC'
  pb-acc-black-1: '#4B4D51'
  pb-acc-black-2: '#63666B'
  pb-acc-black-3: '#96999E'
  pb-acc-black-t: '#F5F5F5'
  pb-acc-on-bold: '#1F1F21'
  # The Plan board's views (#2358, spec #2350): Trello's values for the view switcher and the five views, from
  # design-reference-plan-board/c/ and shared/views.css. The rest of a view's values are the `pb-` tokens above.
  pb-view-panel: '#1F1F21'
  pb-view-off: '#18191A'
  pb-view-soon: '#DDB30E'
  pb-view-later: '#FCA700'
  pb-done-icon: '#82B536'
typography:
  pb-label:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  pb-badge:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 20px
spacing:
  # The Switch boards popover, at Trello's measured width (#2359).
  pb-switch-w: 400px
  # The Table's Add menu (#2453): its Card and List, over the Add button.
  pb-view-add-menu-w: 200px
  # The Switch boards popover's rows, head, search and tile (#2359).
  pb-switch-row-h: 48px
  pb-switch-input-h: 36px
  pb-switch-thumb-w: 40px
  pb-switch-thumb-h: 32px
  # Your Workspaces' tile, the Company's first letter beside its name (#2598).
  pb-switch-ws-tile: 24px
components:
  plan-board-label:
    backgroundColor: '{colors.pb-acc-green-2}'
    textColor: '{colors.pb-acc-green-t}'
    rounded: '{rounded.pb-r-4}'
    padding: 0px 8px
    height: 16px
    typography: '{typography.pb-label}'
  plan-board-badge:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-4}'
    padding: 2px
    # 20 px in the new look (#3702): the badge row under a card's title is a step tighter.
    height: 20px
    typography: '{typography.pb-badge}'
  # The view switcher and the panel the five views are drawn in (#2358): Trello's 304 px switcher popover and its
  # white 8 px panel, inset 12 px over the board, with a 49 px bar over each view.
  plan-board-view-switcher:
    backgroundColor: '{colors.pb-view-panel}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 4px 12px 12px
    shadow: '{shadows.pb-shadow-overlay}'
  plan-board-view-panel:
    backgroundColor: '{colors.pb-view-panel}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-raised}'
  plan-board-view-bar:
    backgroundColor: '{colors.pb-view-panel}'
    textColor: '{colors.pb-list-fg}'
    padding: 8px
    height: 49px
---

# Design System, the Plan board's views part

The Plan board's views and labels (#2358, #2359): the view switcher and the five views, the Switch boards popover, and the ten label hues, as `pb-view-*`, `pb-switch-*` and `pb-acc-*` tokens and their components. A ticket on a view or on labels edits this file, `scripts/plan-board-tokens.mjs` and the view's stylesheet. The rules and where a new token goes are in `../DESIGN.md`.

Switch boards' Recent boards and Your Workspaces (#2598) take its 48 px rows; the Workspace's heading is a 24 px tile with the Company's first letter on `pb-acc-purple-3`.

## The board's name is its switcher (#4547)

The name at the head of a board and the arrow after it are one button (`#switcher-button`, `public/page/board-name.js`): pressing it, or B, opens Switch boards under it, with the search focused. Its accessible name is the board's name with "switch boards". It draws with the head's own tokens and no new one: the name's type, the head's hover, and 44 px high on a phone. A long name is cut with an ellipsis, its whole words in the button's title, so what follows it keeps its place. A public board's visitor has no other board to go to, so theirs is the name as plain text.

Renaming is not on the name: "Rename board" is the board menu's first row for whoever may change the board, and puts the name in edit in place (Enter saves, Escape cancels).

Switch boards ends with two rows, "All Plan boards" (Home) and, for whoever may make a board, "Create board", which opens the one Create board form over the board (`home.md`).

## Review content (#5555)

The reviewer's feed of finished content (`public/page/content-feed.js`, `public/content.css`), a page of its own at `/b/<board>/content`, opened from "Review content" in the board's head: `pb-btn2`, 28 px, first of the board's tools, with the number waiting on `pb-primary`. On a phone the button keeps its eye and its number, and its words are its label. It draws with the shared `pb-` tokens and no new one.

- One piece at a time, on `pb-bg-list`: the channels as tabs over it, then the text at `pb-fs-lg` as written, each line in its own direction, then its pictures. A tab says whether it was opened: a check in `pb-ok`, or a dot in `pb-wait`, and the same in words for a screen reader. The tabs scroll sideways in their own row, and a long name wraps in its tab and is read whole (#5837).
- Over the piece, when the card is due, with its date and time in the reader's own zone, or "No due date" (#5837).
- Several pictures are a carousel that snaps, with the previous and next buttons and "2 of 6" under it; it runs left to right in every language, as the audience's does. A video has the browser's own player and never starts by itself.
- The answers stand beside the piece from 861 px up and stay in view; on a phone they stay at the foot of the screen, in one row, under the reasons and the note. Accept is the one filled button; Reject the idea is `pb-text-danger` words without a fill, so it is not the loudest of the three.
- The reasons are the board's own list (#5838), as toggles, pressed ones on `pb-primary`. A line above them says they are optional: every answer is one press. With an empty list the section is gone and the note stays. "Edit the reasons" opens the list over the page (`reasonList`, `public/page/reason-list.js`), the same one an Admin and the reviewer have in the board menu: a row for each reason with its up, down, rename and remove, and a box to add one under them; every change is saved as it is made. One chosen and then taken off the list is said over the answers, and the note, the comments and the other reasons stay.
- An Admin names the reviewer in the board menu's "Content reviewer": a select with Save beside it, off while the one picked is the one already named, so the arrow keys pass over people without naming them (#5887).
- The note has the microphone of a board's other boxes (`public/page/dictation.js`) at the end of its label's row, 44 px on a phone, so its clock never narrows the note (#5809). The three answers are off while it records and while its words are being written, which a line under the note says.
- A comment is on one part of the piece (#5839; `public/page/content-comments.js`, `public/content-comments.css`): words selected in the text, a point pressed on a picture, or the second a video is at. A button beside each text, picture and video opens the same comment by keyboard: the words are selected in a read-only box, the point is moved by the arrow keys, 1% a press and 10% with Shift. On a phone the button for selected words stands at the foot over the answers, away from the phone's own selection menu.
- Its number stands on the part, on `pb-wait`, and before it in the list under the note; the words it quotes are marked behind the text, whose lines stand further apart so that a number is over a word and hides no letter. The number is a mark, smaller than a finger: pressing it opens its comment, as the full-size Edit in the list does. The comment's box has the note's microphone, and the answers wait for it the same way.
- The comments are kept on the device until an answer is saved. A piece that changed meanwhile shows them apart, "to read and copy", and never sends them with the new version. With no piece left to review, the ones never sent stand on that page. The comments of the version before stand beside the piece, each saying whether its words or its file are still there.
- Opened from a notification of one piece (`?piece=<submission>`), that piece is first while it waits (#5809).
- A picture or a video that did not load says so in its place with "Try again", and Accept is off until it loads. A save that failed says so over the answers with "Try again".
- With none left, the page says so and leads back to the board.
- The cards a list's rule was to send and did not (#5841) are counted under the head in `pb-wait`; pressed, the count opens to each card, a link, with why. The board's "Review content" says the same number after the one that waits; on a phone it is a second number, on `pb-wait`, and the words are its label.

## What a list does to a card that enters it (#5841)

- Under the head of a list whose rules act on a card that enters it stands one line (`listEnters`, `public/page/entering.js`): a bolt, when, and what the rules do, at `pb-fs-12` in `pb-list-fg-subtle`, cut with an ellipsis at the list's width and whole in its label. It is a button, 28 px and 44 px for a finger, outside the head so a drag of the list never starts on it. A list with no such rule has nothing in its place.
- It opens Automation's Rules with that list's rules alone, under a heading that says so, and "Show all rules".
- Ready-made sets (`public/page/rule-sets.js`) is a view of Automation: each set is a rule's card with a select for each of its lists, none chosen for the person, then the reviewer when the set sends and the board has none, and the answers it leaves with a list for each. Under them the rules it makes are written as they will read; what still has to be chosen stands beside "Add the rules", which is off until then.
- In Rules, on a board with a reviewer, a box on a `pb-line-2` line names each answer no rule moves a card for, with a list and "Add rule". It goes once a rule moves the card.

## Focus, the schedule list and joined entries (#5556)

Focus (`public/page/focus-view.js`, `public/focus.css`) is a view of the switcher, offered only on a board that has a content reviewer. It draws with the shared `pb-` tokens and no new one.

- A single column, 840 px at most, in the views' panel: Your Review ("Waiting for" and the reviewer's name, to everyone else), Changes requested, Scheduled, then On hold, Rejected and No date, which are closed until opened. Every section shows its number beside its title, empty ones too; the reviewer's own number is on `pb-primary`, the others on `pb-btn-bg`.
- A card is one row on `pb-card-bg`: its name and number, which open it, its list, its due date as on a card's front, and under them what the section says of it (who submitted it, the reasons and the note, why it is on hold). Names and notes keep their own direction.
- It has no control that decides, moves or dates a card. Your Review leads to "Review content" with the one filled button.
- The Filter narrows the cards listed and never a section's number; a section that hides some says how many.
- The schedule list is chosen in a panel of the board menu, "Schedule list", by an Admin: a select with Save beside it, off while the one picked is the one already named, so the arrow keys pass over lists without naming them (#5891). With none, Focus shows no Scheduled and no No date, and tells an Admin so in one line with a button to choose it.
- On the Calendar, cards said to be one piece's channels and due at the same minute are one entry (`.cal-piece`): the piece's name once in semibold, then a row for each channel with its own box and button. It is dragged, or moved by Alt and an arrow, whole; a move that is refused puts every card back on its date and says so. The Filter shows an entry whole while it shows one of its cards. The schedule list's cards with no due date stand in one line over the days, which scrolls sideways.
- In the Table a card's number stands after its name at `pb-fs-12` in `pb-list-fg-subtle`, as in Focus. The Filter's keyword finds that number alone, with or without `#`.
- On a phone each control is 44 px high and a card's name has a line to itself.

## What a finger presses on a phone

The shared rule, 44 px for every target on a phone, holds in the dense views and on a card front; what is drawn grows only where the target cannot be had without it (`public/views.css`, `public/work-look.css`).

- A view's Close and Add, a Table row's handle, box, name and cells, its headings, a Calendar day's name, box, "+" and "Show all", a Timeline bar's box and name, and a tile's menu are each 44 px. The Table's and the Dashboard's Close has a line of its own over what scrolls.
- A Table row's handle and box are drawn without a pointer over them, as a finger's screen has none.
- A Calendar box and a Timeline bar keep their drawn size; the box's target is around it (`.cal-hit`), and the Timeline's rows of bars stand 44 px apart so two targets never share a point.
- A checklist's item is laid out as a card is: its name whole, its card's name under it, its box under both, all inside its day. A word longer than a day is broken rather than hidden (#4576).
- The pencil on a card front is 24 px as drawn and takes 44 px of the card's corner; the card is at least that tall and its name ends before it.
- A Timeline bar's two resize edges stay 8 px: wider, they would lie over its box and name. The same dates are set in the open card's Dates.

## "Manage this board" in Share (#5563)

An Agent's row in the Share window has a line under it, "Manage this board" with On or Off (`public/page/managing.js`, `public/managing.css`), for the board's Admins. Pressed, it opens in place on `pb-pane`: what the Agent can do, what it can't, who gave it and when, and one button that gives it or takes it back and names the Agent. The words are there before the button is pressed; nothing opens over the window. A rule that stopped because of it says why on its own row of Automation and in the log.
