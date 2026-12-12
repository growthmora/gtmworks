---
name: gtmworks plan-board-views part
description: "The Plan board's views (the switcher, Inbox, Planner, Switch boards) and its labels: their tokens and components."
colors:
  # The Inbox panel's blue wash (#2359), top and bottom (design-reference-plan-board/c/inbox-planner.html,
  # shared/views.css's --vw-inbox-a and --vw-inbox-b).
  pb-inbox-a: '#EEF4FE'
  pb-inbox-a-dark: '#1C2B42'
  pb-inbox-b: '#D8E6FC'
  pb-inbox-b-dark: '#16243A'
  # The Planner's calendar banner (#2598): its wash and its arcs (shared/views.css's --vw-banner-bg and --vw-banner-arc).
  pb-planner-banner: '#E9F2FE'
  pb-planner-banner-dark: '#1C2B42'
  pb-planner-banner-arc: '#669DF1'
  pb-planner-banner-arc-dark: '#1558BC'
  # A label's ten hues, subtle, plain and bold, and the ink on each (Trello's measured accents).
  pb-acc-green-1: '#BAF3DB'
  pb-acc-green-1-dark: '#164B35'
  pb-acc-green-2: '#4BCE97'
  pb-acc-green-2-dark: '#216E4E'
  pb-acc-green-3: '#1F845A'
  pb-acc-green-3-dark: '#4BCE97'
  pb-acc-green-t: '#164B35'
  pb-acc-green-t-dark: '#BAF3DB'
  pb-acc-yellow-1: '#F5E989'
  pb-acc-yellow-1-dark: '#533F04'
  pb-acc-yellow-2: '#EED12B'
  pb-acc-yellow-2-dark: '#7F5F01'
  pb-acc-yellow-3: '#946F00'
  pb-acc-yellow-3-dark: '#DDB30E'
  pb-acc-yellow-t: '#533F04'
  pb-acc-yellow-t-dark: '#F5E989'
  pb-acc-orange-1: '#FCE4A6'
  pb-acc-orange-1-dark: '#693200'
  pb-acc-orange-2: '#FCA700'
  pb-acc-orange-2-dark: '#9E4C00'
  pb-acc-orange-3: '#BD5B00'
  pb-acc-orange-3-dark: '#FCA700'
  pb-acc-orange-t: '#693200'
  pb-acc-orange-t-dark: '#FCE4A6'
  pb-acc-red-1: '#FFD5D2'
  pb-acc-red-1-dark: '#5D1F1A'
  pb-acc-red-2: '#F87168'
  pb-acc-red-2-dark: '#AE2E24'
  pb-acc-red-3: '#C9372C'
  pb-acc-red-3-dark: '#F87168'
  pb-acc-red-t: '#5D1F1A'
  pb-acc-red-t-dark: '#FFD5D2'
  pb-acc-purple-1: '#EED7FC'
  pb-acc-purple-1-dark: '#48245D'
  pb-acc-purple-2: '#C97CF4'
  pb-acc-purple-2-dark: '#803FA5'
  pb-acc-purple-3: '#964AC0'
  pb-acc-purple-3-dark: '#C97CF4'
  pb-acc-purple-t: '#48245D'
  pb-acc-purple-t-dark: '#EED7FC'
  pb-acc-blue-1: '#CFE1FD'
  pb-acc-blue-1-dark: '#123263'
  pb-acc-blue-2: '#669DF1'
  pb-acc-blue-2-dark: '#1558BC'
  pb-acc-blue-3: '#1868DB'
  pb-acc-blue-3-dark: '#669DF1'
  pb-acc-blue-t: '#123263'
  pb-acc-blue-t-dark: '#CFE1FD'
  pb-acc-sky-1: '#C6EDFB'
  pb-acc-sky-1-dark: '#164555'
  pb-acc-sky-2: '#6CC3E0'
  pb-acc-sky-2-dark: '#206A83'
  pb-acc-sky-3: '#227D9B'
  pb-acc-sky-3-dark: '#6CC3E0'
  pb-acc-sky-t: '#164555'
  pb-acc-sky-t-dark: '#C6EDFB'
  pb-acc-lime-1: '#D3F1A7'
  pb-acc-lime-1-dark: '#37471F'
  pb-acc-lime-2: '#94C748'
  pb-acc-lime-2-dark: '#4C6B1F'
  pb-acc-lime-3: '#5B7F24'
  pb-acc-lime-3-dark: '#94C748'
  pb-acc-lime-t: '#37471F'
  pb-acc-lime-t-dark: '#D3F1A7'
  pb-acc-pink-1: '#FDD0EC'
  pb-acc-pink-1-dark: '#50253F'
  pb-acc-pink-2: '#E774BB'
  pb-acc-pink-2-dark: '#943D73'
  pb-acc-pink-3: '#AE4787'
  pb-acc-pink-3-dark: '#E774BB'
  pb-acc-pink-t: '#50253F'
  pb-acc-pink-t-dark: '#FDD0EC'
  pb-acc-black-1: '#DDDEE1'
  pb-acc-black-1-dark: '#4B4D51'
  pb-acc-black-2: '#8C8F97'
  pb-acc-black-2-dark: '#63666B'
  pb-acc-black-3: '#6B6E76'
  pb-acc-black-3-dark: '#96999E'
  pb-acc-black-t: '#1E1F21'
  pb-acc-black-t-dark: '#F5F5F5'
  pb-acc-on-bold: '#FFFFFF'
  pb-acc-on-bold-dark: '#1F1F21'
  # The Plan board's views (#2358, spec #2350): Trello's values for the view switcher and the five views, from
  # design-reference-plan-board/c/ and shared/views.css. The rest of a view's values are the `pb-` tokens above.
  pb-view-panel: '#FFFFFF'
  pb-view-panel-dark: '#1F1F21'
  pb-view-off: '#F8F8F8'
  pb-view-off-dark: '#18191A'
  pb-view-soon: '#E2B203'
  pb-view-soon-dark: '#DDB30E'
  pb-view-later: '#E06C00'
  pb-view-later-dark: '#FCA700'
  pb-done-icon: '#6A9A23'
  pb-done-icon-dark: '#82B536'
typography:
  pb-label:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  pb-badge:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 20px
spacing:
  # The Inbox and Planner panels (#2359), and the Switch boards popover, at Trello's measured widths.
  pb-inbox-w: 274px
  pb-planner-w: 402px
  pb-switch-w: 400px
  # The Table's Add menu (#2453): its Card and List, over the Add button.
  pb-view-add-menu-w: 200px
  pb-inbox-add-h: 36px
  # The Drawer's More menu sources (#2596): a source's tile and the circle of its icon.
  pb-inbox-source-w: 72px
  pb-inbox-source-icon: 44px
  # The Switch boards popover's rows, head, search and tile (#2359), and the Planner's hour.
  pb-switch-row-h: 48px
  pb-switch-input-h: 36px
  pb-switch-thumb-w: 40px
  pb-switch-thumb-h: 32px
  # Your Workspaces' tile, the Company's first letter beside its name (#2598).
  pb-switch-ws-tile: 24px
  pb-planner-hour-h: 48px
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
    height: 24px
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

The Plan board's views and labels (#2358, #2359): the view switcher and the five views, the Inbox, Planner and Switch boards panels, and the ten label hues, as `pb-view-*`, `pb-inbox-*`, `pb-planner-*`, `pb-switch-*` and `pb-acc-*` tokens and their components. A ticket on a view or on labels edits this file, `scripts/plan-board-tokens.mjs` and the view's stylesheet. The rules and where a new token goes are in `../DESIGN.md`.

The Inbox's "More" menu and its sources (#2596, `public/inbox.css`) add no token: the popover is the filter popover's (`.inbox-filter`, 248 px wide there, 274 px here, on `pb-surface` with `pb-shadow-overlay`), its rows are 36 px high on `pb-hover`, and the empty Drawer's source tiles are 44 px circles on `pb-surface` with `pb-shadow-raised`, the "New" badge on `pb-brand-bg`.

The Planner's days ahead, its calendar banner and its settings (#2597, #2598, `public/split.css`): the banner is Trello's 12 px rounded box on `pb-planner-banner` with its arcs in `pb-planner-banner-arc`, a 20 px heading and the brand button; the ⋯ popover and its Connect and Settings panels are the view menu's (`pb-surface`, `pb-shadow-overlay`, 32 px rows on `pb-hover`). A day ahead is the one-day List's heading, count and 54 px cards; an Inbox card dragged over a list or a day rings it with `pb-focus-ring`. Switch boards' Recent boards and Your Workspaces (#2598) take its 48 px rows; the Workspace's heading is a 24 px tile with the Company's first letter on `pb-acc-purple-3`.
