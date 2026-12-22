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
  pb-create-bg: '#F5F5F5'
  pb-create-hover: '#FFFFFF'
  pb-create-fg: '#121212'
  pb-logo-fg: '#A9ABAF'
  pb-notif-bg: '#F87168'
  pb-notif-fg: '#1F1F21'
  pb-boardbar-bg: '#161616'
  pb-boardbar-fg: '#F5F5F5'
  pb-boardbar-hover: '#F5F5F50F'
  pb-boardbar-active-bg: '#F5F5F51A'
  pb-boardbar-active-fg: '#F5F5F5'
  pb-share-bg: '#00000000'
  pb-share-hover: '#F5F5F50F'
  pb-share-fg: '#F5F5F5CC'
  pb-star-on: '#E2B203'
  pb-list-bg: '#1B1B1B'
  pb-list-fg: '#F5F5F5'
  pb-list-fg-subtle: '#F5F5F59E'
  # A panel laid over the board and its sunken side (#2361), Trello's overlay and sunken surfaces.
  pb-surface-overlay: '#2B2C2F'
  pb-surface-sunken: '#18191A'
  pb-text-danger: '#FD9891'
  pb-text-subtlest: '#96999E'
  pb-addlist-bg: '#F5F5F514'
  pb-addlist-hover: '#F5F5F521'
  pb-addlist-fg: '#F5F5F5CC'
  pb-card-bg: '#242424'
  pb-card-fg: '#F5F5F5'
  pb-card-hover-ring: '#F5F5F538'
  pb-placeholder-bg: '#E3E4F21F'
  pb-hover: '#CECED912'
  pb-pressed: '#E3E4F21F'
  pb-btn-bg: '#CECED912'
  pb-btn-hover: '#E3E4F21F'
  pb-btn-fg: '#A9ABAF'
  pb-primary-bg: '#F5F5F5'
  pb-primary-hover: '#DBDBDB'
  pb-primary-fg: '#121212'
  pb-selected-bg: '#F5F5F51A'
  pb-selected-fg: '#F5F5F5'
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
  pb-nav-active-bg: '#F5F5F51A'
  pb-nav-active-fg: '#F5F5F5'
  pb-scroll-thumb: '#FFFFFF4D'
  pb-scroll-track: '#00000040'
  pb-list-scroll-thumb: '#63666B'
  pb-input-hover: '#2B2C2F'
  # The popovers and the Share dialog (#2353), read from the same reference: Trello's overlay surface, its title and
  # link, and the blanket behind a dialog.
  pb-pop-bg: '#2B2C2F'
  pb-pop-title: '#A9ABAF'
  pb-link: '#F5F5F5'
  pb-blanket: '#10121499'
  pb-sunken-bg: '#22272B'
typography:
  pb-font:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  pb-body:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  pb-board-name:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 653
    lineHeight: 32px
  # The board's head and the board on a computer (#3798): 13 px, the body's weight and line.
  pb-board-head:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  pb-list-name:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  # A card front's title in the layout's look (#3702, design-reference-layout's .card-title): 13 px on a computer.
  pb-front-title:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
  pb-logo:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 17px
    fontWeight: 700
    lineHeight: 24px
  pb-button:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  # The board menu in the new look (#3704, design-reference-layout): 13 px, its head at 1.5 and its rows at 1.4.
  pb-work-menu:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19.5px
  pb-work-row:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18.2px
rounded:
  pb-r-3: 3px
  pb-r-4: 4px
  pb-r-6: 6px
  pb-r-8: 8px
  pb-r-12: 12px
  pb-r-full: 9999px
spacing:
  pb-topbar-h: 48px
  pb-boardbar-h: 44px
  pb-list-w: 264px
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
  # A card front's lift in the layout's look (#3702, design-reference-layout's --sh-card).
  pb-shadow-front: '#00000059 0px 1px 0px 0px'
  pb-shadow-overlay: '#BDBDBD1F 0px 0px 0px 1px, #0104045C 0px 8px 12px, #01040480 0px 0px 1px 1px'
components:
  # The Plan board's Trello look (#2351): the board's own components, measured from design-reference-plan-board.
  plan-board-topbar:
    backgroundColor: '{colors.gw-bg-chrome}'
    textColor: '{colors.pb-topbar-fg}'
    padding: 8px
    height: '{spacing.pb-topbar-h}'
    typography: '{typography.pb-body}'
  # The board in the layout's look (#3702, design-reference-layout): its header one 44 px row, its lists on the shell's
  # list surface at 8 px radius with a hairline and no lift, its card fronts 13 px, and Add a card a 28 px row.
  # The board's head in the approved layout (#3798, design-reference-layout .page-head): on the page's own ground, 12 px in
  # from each edge, at the board's 13 px on a computer (#3849).
  plan-board-header:
    backgroundColor: transparent
    textColor: '{colors.pb-boardbar-fg}'
    padding: 0px 12px
    height: '{spacing.pb-boardbar-h}'
    typography: '{typography.pb-board-head}'
  plan-board-list:
    backgroundColor: '{colors.pb-list-bg}'
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-8}'
    padding: 0px 0px 4px
  plan-board-card:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 8px 8px 4px 10px
    shadow: '{shadows.pb-shadow-front}'
    typography: '{typography.pb-front-title}'
  plan-board-add-card:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-6}'
    padding: 0px 8px
    height: 28px
    typography: '{typography.pb-button}'
  plan-board-create-popover:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-page-text}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
  # The board menu (#2354), in the new look (#3704, design-reference-layout's board menu): a popover under the board's ⋯
  # on the shell's popover surface, its 40 px head and its 28 px rows.
  plan-board-menu:
    backgroundColor: '{colors.gw-bg-card}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 0px
    shadow: '{shadows.gw-shadow-popover}'
  plan-board-menu-head:
    backgroundColor: transparent
    textColor: '{colors.gw-text-1}'
    padding: 0px 4px 0px 12px
    height: 40px
    typography: '{typography.pb-work-menu}'
  plan-board-menu-row:
    backgroundColor: transparent
    textColor: '{colors.gw-text-1}'
    rounded: '{rounded.pb-r-6}'
    padding: 0px 8px
    height: 28px
    typography: '{typography.pb-work-row}'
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

The Plan board's own part of the design system (ADR 0054). `DESIGN.md` at the repo root keeps the shared system: the colours, type, spacing, radii, shadows and motion every screen draws with, and the rules that hold everywhere. The Plan board's part is itself a file per area, so tickets on different Plan board screens never edit one file (a file of the Add-on is held to 600 lines, `tests/plan-board-shape.test.mjs`). This file keeps the board, its lists and cards, the top bars, the popovers and the menus, and the rules below; `design/card.md` keeps the open card and the quick card editor, `design/home.md` the boards home, workspace pages, settings, shortcuts, Automation and Power-Ups, and `design/views.md` the views and the labels. Each is the `pb-` tokens and `plan-board-` components of its area in its front matter. A ticket on a Plan board screen edits that screen's file (and the stylesheet and the generator named below), never `DESIGN.md`, so it never conflicts with a ticket on another screen. A value the Plan board shares with the rest of gtmworks stays in `DESIGN.md` and is read by its `gw-` name (`scripts/plan-board-tokens.mjs` lists each). Its frame is gtmworks's (#3701): the top bar takes the shell's `gw-bg-chrome`, the page and a board with no background of its own the shell's `gw-bg-pane`, and the board moves on the shell's motion (`--pb-dur-fast`, `--pb-dur`, `--pb-ease-out`), so the Plan tab of the Work page sits in the one frame every page has. Its board is the layout's too (#3702, `design-reference-layout/`): the board header is one 44 px row on the shell's pane (in the Work page it carries the Plan and Kanban tabs and the shell hides its own head row; on a phone each tab is 44 × 44 px, and a board's name too long for its room ends in "…", #3849), lists are 264 px on `gw-bg-list` at 8 px radius with a hairline, card fronts on `gw-bg-card`, the board's ground is `gw-bg-sunken`, and Create is the shell's light solid button; `public/work-look.css` draws them.

**Where the values live.** The front matters of this file and of the three in `design/` are the one source of the Plan board's values, as `DESIGN.md`'s is of the shared ones (#808). `node scripts/plan-board-tokens.mjs write` writes `addons/plan-board/public/tokens.css` (every `pb-` token as `--pb-<name>` on `:root`, with the shared values it reads) and `addons/plan-board/label-colours.mjs` from them and `DESIGN.md`'s; `check` fails when either differs. `lib/design-tokens.mjs` holds the shared part only, so a change to a Plan board token rewrites neither it nor the shared `DESIGN.md`. A name here that starts with `pb-` is a token; a component here starts with `plan-board-` and is read from the drawn page by `tests/design-components.spec.ts` like the shared ones. The Plan board is dark only and left to right, as gtmworks is (ADR 0070): each token holds its one dark value, and there is no `-dark` twin and no theme switch.

**Where a new token goes.** A new Plan board colour, size, radius, type or shadow is a `pb-` entry in the front matter of the file of its area (a name goes in the part whose prefixes it starts with, `lib/design-parts.mjs`; the rest are here), a line in `scripts/plan-board-tokens.mjs` naming its `--pb-` property, and the stylesheet that uses it under `addons/plan-board/public/`. A value that is not the Plan board's own (the whole product would use it) goes in `DESIGN.md` instead.

**The Map Ground Rule.** The earth is never mirrored, so the Plan board's map tiles and pins are placed from the map's top left (`addons/plan-board/public/map.css`), while its buttons and attribution keep to inline-start and inline-end, as `DESIGN.md`'s Logical Axis Rule asks everywhere else.

**The Settled Rule.** Every Plan board region that reads says when it settled, as the app's regions do (`app/settled.tsx`, #2752; the Plan board's, #2890): its element holds `aria-busy="true"` while a read it owns is open and `"false"` once the answer, or what a failure says, is drawn. A write whose answer draws the board, the open card or the dashboard tiles holds those three busy from its send until its answer is drawn (`write` in `page/board.js`, #3068, ADR 0064), as a read of the board does. The regions are the board's lists and cards (`#canvas`), the open card (`.card-window`, its history read as it opens and each older page), the bell (`#bell-panel`), the dashboard tiles (`.dashboard`), the board's Activity (`#activity-list`), Automation (`#automation-panel`), the person's cards and activity (`#mine-body`), Company views (`#company-views-body`), the past exports (`#exports`), and search's results and its drop (`#search-results`, `#search-suggestions`). `addons/plan-board/public/page/settled.js` is the one way a module says it: a region is named once with where its element is (`region`), each read it owns runs through `reading` (or `hold`, for a read that hands over to the next), and an element drawn anew writes `busyOf` as it is drawn. A region the server draws empty and reads at once starts with `aria-busy="true"` in its HTML, so nothing sees it settled before its first read. Nothing is drawn differently while a region is busy: the signal is for a screen reader and for a test, which waits on it with `tests/settled.ts`, never on a time or a count of requests.
