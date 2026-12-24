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
