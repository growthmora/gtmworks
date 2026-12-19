---
name: gtmworks plan-board-home part
description: "The Plan board's boards home, workspace pages, settings, shortcuts dialog, Automation and Power-Ups: their tokens and components."
colors:
  # The boards home and the workspace pages (#2360), from design-reference-plan-board/d.css and MEASURE.md 19-boards-home.
  pb-page-text: '#CECFD2'
  pb-page-text-subtle: '#A9ABAF'
  pb-page-text-subtlest: '#96999E'
  pb-page-icon-subtle: '#A9ABAF'
  pb-page-link: '#669DF1'
  pb-page-hover: '#242528'
  pb-page-sunken: '#18191A'
  pb-border-selected: '#669DF1'
  pb-tile-star-fg: '#FFFFFF'
  pb-tile-star-hover: '#00000029'
  pb-tile-tag-bg: '#FFFFFFE6'
  pb-tile-tag-fg: '#292A2E'
  # The Plan board's account pages and the keyboard shortcuts dialog (#2362): Trello's home top bar, its settings
  # frame and the dialog's surface, read from design-reference-plan-board/shared/tokens.css and d.css.
  pb-home-topbar-bg: '#0C66E4'
  pb-home-topbar-fg: '#FFFFFF'
  pb-settings-side-bg: '#18191A'
  pb-settings-main-bg: '#1F1F21'
  pb-surface-hovered: '#242528'
  pb-background-neutral: '#CECED912'
  pb-background-neutral-hovered: '#E3E4F21F'
  pb-icon-success: '#82B536'
typography:
  pb-home-heading:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 653
    lineHeight: 24px
  pb-tile-heading:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 653
    lineHeight: 20px
  pb-table-head:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 653
    lineHeight: 16px
  pb-calendar-card:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  pb-settings-title:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 24px
    fontWeight: 653
    lineHeight: 32px
  pb-settings-nav:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  pb-shortcut-key:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 20px
  pb-dialog-title:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 24px
  # The new look's type (#3704, design-reference-layout): 13 px rows and body, a 16 px section title, the menu's 1.5 and
  # 1.4 line heights.
  pb-work-nav:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 13px
  pb-work-nav-current:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 500
    lineHeight: 13px
  pb-work-body:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  pb-work-menu:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19.5px
  pb-work-row:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18.2px
  pb-work-section-title:
    fontFamily: '"InterVariable", "Inter", "Noto Sans Arabic", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
spacing:
  pb-settings-side-w: 296px
  pb-settings-content-w: 1144px
  pb-settings-control-h: 40px
  pb-settings-keyword-w: 250px
  pb-settings-select-w: 240px
  pb-shortcuts-w: 674px
  # The boards home's own states (#2458), from design-reference-plan-board/shared/d.css: Home's feed with its aside,
  # Create Workspace's row in the navigation, a due pill, a gallery chip and Create new board's photo grid.
  pb-home-feed-aside-w: 280px
  pb-home-feed-gap: 40px
  pb-home-ws-w: 248px
  pb-home-row-h: 36px
  pb-home-due-pill-h: 24px
  pb-home-chip-h: 32px
  pb-home-create-photos-h: 180px
  # A card or board mention's mark in the @ list (#2455).
  pb-home-mention-mark: 24px
components:
  # The boards home and the workspace Table and Calendar (#2360), from design-reference-plan-board/d.css and MEASURE.md.
  plan-board-home-nav-item:
    backgroundColor: transparent
    textColor: '{colors.gw-text-2}'
    padding: 0px 8px
    height: 28px
    rounded: '{rounded.pb-r-6}'
    typography: '{typography.pb-work-nav}'
  plan-board-home-tile:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-on-cover}'
    rounded: '{rounded.pb-r-8}'
    height: 96px
  plan-board-home-create-tile:
    backgroundColor: transparent
    textColor: '{colors.gw-text-2}'
    rounded: '{rounded.pb-r-8}'
    padding: 8px
    height: 96px
    typography: '{typography.pb-work-body}'
  plan-board-home-section-title:
    backgroundColor: transparent
    textColor: '{colors.gw-text-1}'
    typography: '{typography.pb-work-section-title}'
  plan-board-workspace-table-head:
    backgroundColor: transparent
    textColor: '{colors.pb-page-text-subtle}'
    padding: 8px
    typography: '{typography.pb-table-head}'
  plan-board-workspace-calendar-card:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-page-text}'
    rounded: '{rounded.pb-r-4}'
    padding: 4px 8px
    typography: '{typography.pb-calendar-card}'
  # The account pages' settings frame and the shortcuts dialog (#2362).
  plan-board-settings-nav:
    backgroundColor: '{colors.gw-bg-active}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-6}'
    padding: 0px 8px
    height: 28px
    typography: '{typography.pb-work-nav-current}'
  plan-board-settings-title:
    textColor: '{colors.pb-list-fg}'
    height: 24px
    typography: '{typography.pb-work-section-title}'
  plan-board-shortcuts-dialog:
    backgroundColor: '{colors.pb-surface-overlay}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-12}'
    padding: 24px 32px 32px
    shadow: '{shadows.pb-shadow-overlay}'
    typography: '{typography.pb-body}'
  plan-board-shortcuts-key:
    backgroundColor: '{colors.pb-background-neutral}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-4}'
    padding: 0px 12px
    height: 32px
    typography: '{typography.pb-shortcut-key}'
  # Automation and Power-Ups (#2361), in the new look (#3704, design-reference-layout): a page over the board on the
  # shell's pane, its side menu of 28 px rows, a rule's raised card and a Power-Up's card and 28 px icon.
  plan-board-automation-panel:
    backgroundColor: '{colors.gw-bg-pane}'
    textColor: '{colors.pb-list-fg}'
    rounded: 0px
    padding: 0px
  plan-board-automation-side:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg}'
    padding: 12px 8px
    typography: '{typography.pb-work-menu}'
  plan-board-automation-rule:
    backgroundColor: '{colors.gw-bg-raise}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 12px
  plan-board-power-up-card:
    backgroundColor: '{colors.gw-bg-raise}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 12px
  plan-board-power-up-icon:
    backgroundColor: '{colors.pb-acc-blue-3}'
    textColor: '{colors.pb-acc-on-bold}'
    rounded: '{rounded.pb-r-6}'
    size: 28px
---

# Design System, the Plan board's home part

The Plan board's boards home, workspace pages, account settings, keyboard shortcuts dialog, Automation and Power-Ups (#2360, #2362): `pb-page-*`, `pb-tile-*`, `pb-home-*`, `pb-settings-*` and the other tokens of those screens, and their `plan-board-home-*`, `-workspace-*`, `-settings-*`, `-shortcuts-*`, `-automation-*` and `-power-up-*` components. A ticket on one of those screens edits this file, `scripts/plan-board-tokens.mjs` and the screen's stylesheet. The rules and where a new token goes are in `../DESIGN.md`.

## The new look (#3704)

These screens take the layout's look (`design-reference-layout/`, spec #3698), as the board did in #3702, and draw only with tokens already in `tokens.css` (the shell's, read by their `pb-` names: `--pb-pane`, `--pb-text-1`…`3`, `--pb-hover`, `--pb-active`, `--pb-btn2`, `--pb-primary`, `--pb-line-1`/`2`, `--pb-row`, `--pb-row-lg`, `--pb-row-touch`, `--pb-head-h`, the `--pb-fs-*` sizes and `--pb-r-*` radii): no new token. Each stylesheet comes after the older one it changes, so it is the last word:

- `public/work-home.css`: inside the Work page every page but a board's has the page's one head row (`.work-head`, 44 px: the Plan and Kanban tabs, the page's name, its own actions such as Create board and Create board with AI), and the old top bar is not drawn there. The boards home is a frame at most 1240 wide with a 220 px left navigation in the layout's groups (Home and Templates; the Company, named; You; the install owner's), each a labelled `nav` with its small heading; its sections, the Company's boards' search and sort bar, 96 px tiles, the templates gallery with its built-in and Company groups, and on a phone the navigation as a strip and the tiles in two columns.
- `public/work-pages-around.css`: the person's own pages (the settings frame, its 220 px sidebar, no close inside Work: the head row's Plan tab is the way back), the Company views, Guests (Single-board and Multi-board groups), Reported content, Import and the other Company pages, on the same frame.
- `public/work-menus.css`: the board menu's panels (Copy board's Keep templates, a label's No colour, Custom Fields' Suggested fields).
- `public/work-pages.css`: Automation's page (`?automation=<view>`) and the Power-Ups directory (`?power-ups`), the question asked before a used Power-Up is turned off, and Reports by email.
