---
name: gtmworks plan-board part
description: "The Plan board Add-on's part of the design system: the board, its lists and cards, the top bars, the popovers and the menus, Trello's look as its own named set, beside the shared system in DESIGN.md."
colors:
  # The Plan board's Trello look (#2351, ADR 0045 as amended by decision 0158): its own named set, read from
  # design-reference-plan-board/MEASURE.md section 01-board and shared/tokens.css. Sizes never change between themes.
  pb-topbar-fg: '#A9ABAF'
  pb-topbar-hover: '#CECED912'
  pb-topbar-pressed: '#E3E4F21F'
  pb-search-bg: '#242528'
  pb-search-border: '#7E8188'
  pb-search-fg: '#CECFD2'
  pb-create-bg: '#669DF1'
  pb-create-hover: '#8FB8F6'
  pb-create-fg: '#1F1F21'
  pb-logo-fg: '#A9ABAF'
  pb-notif-bg: '#F87168'
  pb-notif-fg: '#1F1F21'
  pb-boardbar-bg: '#0000003D'
  pb-boardbar-fg: '#FFFFFF'
  pb-boardbar-hover: '#FFFFFF33'
  pb-boardbar-active-bg: '#DCDFE4'
  pb-boardbar-active-fg: '#172B4D'
  pb-share-bg: '#DCDFE4'
  pb-share-hover: '#C7CCD3'
  pb-share-fg: '#172B4D'
  pb-star-on: '#E2B203'
  pb-list-bg: '#101204'
  pb-list-fg: '#CECFD2'
  pb-list-fg-subtle: '#A9ABAF'
  # A panel laid over the board and its sunken side (#2361), Trello's overlay and sunken surfaces.
  pb-surface-overlay: '#2B2C2F'
  pb-surface-sunken: '#18191A'
  pb-text-danger: '#FD9891'
  pb-text-subtlest: '#96999E'
  pb-addlist-bg: '#FFFFFF3D'
  pb-addlist-hover: '#FFFFFF29'
  pb-addlist-fg: '#FFFFFF'
  pb-card-bg: '#242528'
  pb-card-fg: '#CECFD2'
  pb-card-hover-ring: '#8FB8F6'
  pb-placeholder-bg: '#E3E4F21F'
  pb-hover: '#CECED912'
  pb-pressed: '#E3E4F21F'
  pb-btn-bg: '#CECED912'
  pb-btn-hover: '#E3E4F21F'
  pb-btn-fg: '#A9ABAF'
  pb-primary-bg: '#669DF1'
  pb-primary-hover: '#8FB8F6'
  pb-primary-fg: '#1F1F21'
  pb-selected-bg: '#1C2B42'
  pb-selected-fg: '#669DF1'
  pb-danger-bg: '#F87168'
  pb-danger-hover: '#FD9891'
  pb-danger-fg: '#1F1F21'
  pb-focus: '#8FB8F6'
  pb-input-bg: '#242528'
  pb-input-border: '#7E8188'
  pb-divider: '#E3E4F21F'
  pb-due-soon-bg: '#FBC828'
  pb-due-soon-fg: '#1F1F21'
  pb-due-over-bg: '#F87168'
  pb-due-over-fg: '#1F1F21'
  pb-due-done-bg: '#94C748'
  pb-due-done-fg: '#1F1F21'
  pb-check-done-bg: '#94C748'
  pb-check-done-fg: '#1F1F21'
  pb-nav-bg: '#18191B'
  pb-nav-active-bg: '#1C2B42'
  pb-nav-active-fg: '#669DF1'
  pb-scroll-thumb: '#FFFFFF4D'
  pb-scroll-track: '#00000040'
  pb-list-scroll-thumb: '#63666B'
  pb-input-hover: '#2B2C2F'
  # The popovers and the Share dialog (#2353), read from the same reference: Trello's overlay surface, its title and
  # link, and the blanket behind a dialog.
  pb-pop-bg: '#2B2C2F'
  pb-pop-title: '#A9ABAF'
  pb-link: '#669DF1'
  pb-blanket: '#10121499'
  pb-sunken-bg: '#22272B'
typography:
  pb-font:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  pb-body:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  pb-board-name:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 653
    lineHeight: 32px
  pb-list-name:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  pb-logo:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 17px
    fontWeight: 700
    lineHeight: 24px
  pb-button:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
rounded:
  pb-r-3: 3px
  pb-r-4: 4px
  pb-r-6: 6px
  pb-r-8: 8px
  pb-r-12: 12px
  pb-r-full: 9999px
spacing:
  pb-topbar-h: 48px
  pb-boardbar-h: 56px
  pb-list-w: 272px
  pb-card-w: 246px
  pb-panel-h: 56px
  pb-pop-w: 304px
  pb-info-w: 360px
  pb-filter-w: 384px
  pb-notif-w: 432px
  pb-share-w: 584px
  pb-pop-h: 48px
  # The open card's popovers (#2356), read from the approved drawing (decision 0158; sections 11 to 18 of MEASURE.md):
  # 304 px wide, a 32 px back and close button either side of the 48 px head, rows 12 px in (280 wide), the Dates
  # calendar and its fields 270 wide, a 90 x 36 date field, 40 px rows and inputs, and Cover's 54 x 36 cell of a 50 x 32 tile.
  pb-pop-btn: 32px
  pb-pop-gap: 8px
  pb-pop-pad: 12px
  pb-pop-dates-w: 270px
  pb-pop-cal-h: 292px
  pb-pop-field-w: 90px
  pb-pop-field-h: 36px
  pb-pop-row-h: 40px
  pb-pop-cell-w: 54px
  pb-pop-tile-w: 50px
  pb-pop-tile-h: 32px
shadows:
  pb-shadow-raised: '#00000000 0px 0px 0px 1px, #01040480 0px 1px 1px, #01040480 0px 0px 1px'
  pb-shadow-overlay: '#BDBDBD1F 0px 0px 0px 1px, #0104045C 0px 8px 12px, #01040480 0px 0px 1px 1px'
components:
  # The Plan board's Trello look (#2351): the board's own components, measured from design-reference-plan-board.
  plan-board-topbar:
    backgroundColor: '{colors.gw-bg-chrome}'
    textColor: '{colors.pb-topbar-fg}'
    padding: 8px
    height: '{spacing.pb-topbar-h}'
    typography: '{typography.pb-body}'
  plan-board-header:
    backgroundColor: '{colors.pb-boardbar-bg}'
    textColor: '{colors.pb-boardbar-fg}'
    padding: 12px
    height: '{spacing.pb-boardbar-h}'
    typography: '{typography.pb-body}'
  plan-board-list:
    backgroundColor: '{colors.pb-list-bg}'
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-12}'
    padding: 0px 0px 4px
    shadow: '{shadows.pb-shadow-raised}'
  plan-board-card:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 8px 12px 4px
    shadow: '{shadows.pb-shadow-raised}'
    typography: '{typography.pb-body}'
  plan-board-add-card:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-8}'
    padding: 6px 12px 6px 8px
    height: 32px
    typography: '{typography.pb-button}'
  plan-board-create-popover:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-page-text}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
  # The board menu (#2354): Trello's popover at the board's end side, its 48 px header and its 36 px rows.
  plan-board-menu:
    backgroundColor: '{colors.pb-pop-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 0px
    shadow: '{shadows.pb-shadow-overlay}'
  plan-board-menu-head:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    padding: 8px
    height: 48px
    typography: '{typography.pb-body}'
  plan-board-menu-row:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-6}'
    padding: 8px 12px
    height: 36px
    typography: '{typography.pb-button}'
  # The list menu, the card composer and the quick editor (#2352), measured from design-reference-plan-board a/list-menu.html
  # and a/composer.html: a 304 px popover on Trello's raised overlay shadow, and its 32 px menu rows.
  plan-board-popover:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
  plan-board-menu-item:
    backgroundColor: transparent
    textColor: '{colors.pb-card-fg}'
    padding: 6px 12px
    height: 32px
    typography: '{typography.pb-body}'
---

# Design System, the Plan board's part

The Plan board's own part of the design system (ADR 0054). `DESIGN.md` at the repo root keeps the shared system: the colours, type, spacing, radii, shadows and motion every screen draws with, and the rules that hold everywhere. The Plan board's part is itself a file per area, so tickets on different Plan board screens never edit one file (a file of the Add-on is held to 600 lines, `tests/plan-board-shape.test.mjs`). This file keeps the board, its lists and cards, the top bars, the popovers and the menus, and the rules below; `design/card.md` keeps the open card and the quick card editor, `design/home.md` the boards home, workspace pages, settings, shortcuts, Automation and Power-Ups, and `design/views.md` the views and the labels. Each is the `pb-` tokens and `plan-board-` components of its area in its front matter. A ticket on a Plan board screen edits that screen's file (and the stylesheet and the generator named below), never `DESIGN.md`, so it never conflicts with a ticket on another screen. A value the Plan board shares with the rest of gtmworks stays in `DESIGN.md` and is read by its `gw-` name (`scripts/plan-board-tokens.mjs` lists each). Its frame is gtmworks's (#3701): the top bar takes the shell's `gw-bg-chrome`, the page and a board with no background of its own the shell's `gw-bg-pane`, and the board moves on the shell's motion (`--pb-dur-fast`, `--pb-dur`, `--pb-ease-out`), so the Plan tab of the Work page sits in the one frame every page has.

**Where the values live.** The front matters of this file and of the three in `design/` are the one source of the Plan board's values, as `DESIGN.md`'s is of the shared ones (#808). `node scripts/plan-board-tokens.mjs write` writes `addons/plan-board/public/tokens.css` (every `pb-` token as `--pb-<name>` on `:root`, with the shared values it reads) and `addons/plan-board/label-colours.mjs` from them and `DESIGN.md`'s; `check` fails when either differs. `lib/design-tokens.mjs` holds the shared part only, so a change to a Plan board token rewrites neither it nor the shared `DESIGN.md`. A name here that starts with `pb-` is a token; a component here starts with `plan-board-` and is read from the drawn page by `tests/design-components.spec.ts` like the shared ones. The Plan board is dark only and left to right, as gtmworks is (ADR 0070): each token holds its one dark value, and there is no `-dark` twin and no theme switch.

**Where a new token goes.** A new Plan board colour, size, radius, type or shadow is a `pb-` entry in the front matter of the file of its area (a name goes in the part whose prefixes it starts with, `lib/design-parts.mjs`; the rest are here), a line in `scripts/plan-board-tokens.mjs` naming its `--pb-` property, and the stylesheet that uses it under `addons/plan-board/public/`. A value that is not the Plan board's own (the whole product would use it) goes in `DESIGN.md` instead.

**The Map Ground Rule.** The earth is never mirrored, so the Plan board's map tiles and pins are placed from the map's top left (`addons/plan-board/public/map.css`), while its buttons and attribution keep to inline-start and inline-end, as `DESIGN.md`'s Logical Axis Rule asks everywhere else.

**The Settled Rule.** Every Plan board region that reads says when it settled, as the app's regions do (`app/settled.tsx`, #2752; the Plan board's, #2890): its element holds `aria-busy="true"` while a read it owns is open and `"false"` once the answer, or what a failure says, is drawn. A write whose answer draws the board, the open card or the dashboard tiles holds those three busy from its send until its answer is drawn (`write` in `page/board.js`, #3068, ADR 0064), as a read of the board does. The regions are the board's lists and cards (`#canvas`), the open card (`.card-window`, its history read as it opens and each older page), the bell (`#bell-panel`), the dashboard tiles (`.dashboard`), the board's Activity (`#activity-list`), Automation (`#automation-panel`), the person's cards and activity (`#mine-body`), Company views (`#company-views-body`), the past exports (`#exports`), and search's results and its drop (`#search-results`, `#search-suggestions`). `addons/plan-board/public/page/settled.js` is the one way a module says it: a region is named once with where its element is (`region`), each read it owns runs through `reading` (or `hold`, for a read that hands over to the next), and an element drawn anew writes `busyOf` as it is drawn. A region the server draws empty and reads at once starts with `aria-busy="true"` in its HTML, so nothing sees it settled before its first read. Nothing is drawn differently while a region is busy: the signal is for a screen reader and for a test, which waits on it with `tests/settled.ts`, never on a time or a count of requests.
