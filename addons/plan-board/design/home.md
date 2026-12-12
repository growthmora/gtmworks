---
name: gtmworks plan-board-home part
description: "The Plan board's boards home, workspace pages, settings, shortcuts dialog, Automation and Power-Ups: their tokens and components."
colors:
  # The boards home and the workspace pages (#2360), from design-reference-plan-board/d.css and MEASURE.md 19-boards-home.
  pb-page-bg: '#FFFFFF'
  pb-page-bg-dark: '#1F1F21'
  pb-page-text: '#292A2E'
  pb-page-text-dark: '#CECFD2'
  pb-page-text-subtle: '#505258'
  pb-page-text-subtle-dark: '#A9ABAF'
  pb-page-text-subtlest: '#6B6E76'
  pb-page-text-subtlest-dark: '#96999E'
  pb-page-icon-subtle: '#505258'
  pb-page-icon-subtle-dark: '#A9ABAF'
  pb-page-link: '#1868DB'
  pb-page-link-dark: '#669DF1'
  pb-page-hover: '#F0F1F2'
  pb-page-hover-dark: '#242528'
  pb-page-sunken: '#F8F8F8'
  pb-page-sunken-dark: '#18191A'
  pb-border-selected: '#1868DB'
  pb-border-selected-dark: '#669DF1'
  pb-tile-star-fg: '#FFFFFF'
  pb-tile-star-hover: '#00000029'
  pb-tile-tag-bg: '#FFFFFFE6'
  pb-tile-tag-fg: '#292A2E'
  # The Plan board's account pages and the keyboard shortcuts dialog (#2362): Trello's home top bar, its settings
  # frame and the dialog's surface, read from design-reference-plan-board/shared/tokens.css and d.css.
  pb-home-topbar-bg: '#0C66E4'
  pb-home-topbar-fg: '#FFFFFF'
  pb-settings-side-bg: '#F8F8F8'
  pb-settings-side-bg-dark: '#18191A'
  pb-settings-main-bg: '#FFFFFF'
  pb-settings-main-bg-dark: '#1F1F21'
  pb-surface-hovered: '#F0F1F2'
  pb-surface-hovered-dark: '#242528'
  pb-background-neutral: '#0515240F'
  pb-background-neutral-dark: '#CECED912'
  pb-background-neutral-hovered: '#0B120E24'
  pb-background-neutral-hovered-dark: '#E3E4F21F'
  pb-icon-success: '#6A9A23'
  pb-icon-success-dark: '#82B536'
typography:
  pb-home-heading:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 653
    lineHeight: 24px
  pb-tile-heading:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 653
    lineHeight: 20px
  pb-table-head:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 653
    lineHeight: 16px
  pb-calendar-card:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  pb-settings-title:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 24px
    fontWeight: 653
    lineHeight: 32px
  pb-settings-nav:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  pb-shortcut-key:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 20px
  pb-dialog-title:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 24px
spacing:
  pb-settings-side-w: 296px
  pb-settings-content-w: 1144px
  pb-settings-form-w: 530px
  pb-settings-control-h: 40px
  pb-settings-bio-h: 96px
  pb-settings-keyword-w: 250px
  pb-settings-list-w: 760px
  pb-settings-art: 64px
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
    textColor: '{colors.pb-page-text}'
    padding: 0px 12px
    height: 36px
    rounded: '{rounded.pb-r-8}'
    typography: '{typography.pb-button}'
  plan-board-home-tile:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-page-text}'
    rounded: '{rounded.pb-r-8}'
    height: 108px
    shadow: '{shadows.pb-shadow-raised}'
  plan-board-home-create-tile:
    backgroundColor: '{colors.pb-hover}'
    textColor: '{colors.pb-page-text-subtle}'
    rounded: '{rounded.pb-r-8}'
    padding: 8px
    height: 108px
    shadow: '{shadows.pb-shadow-raised}'
    typography: '{typography.pb-body}'
  plan-board-home-section-title:
    backgroundColor: transparent
    textColor: '{colors.pb-page-text}'
    typography: '{typography.pb-tile-heading}'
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
    backgroundColor: '{colors.pb-selected-bg}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 6px 8px
    height: 34px
    typography: '{typography.pb-settings-nav}'
  plan-board-settings-title:
    textColor: '{colors.pb-list-fg}'
    height: 32px
    typography: '{typography.pb-settings-title}'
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
  # Automation and Power-Ups (#2361): the panel laid over the board, its sunken side menu, a rule's card and a
  # Power-Up's card and icon, from design-reference-plan-board/d/ and shared/d.css.
  plan-board-automation-panel:
    backgroundColor: '{colors.pb-surface-overlay}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 0px
    shadow: '{shadows.pb-shadow-overlay}'
  plan-board-automation-side:
    backgroundColor: '{colors.pb-surface-sunken}'
    textColor: '{colors.pb-list-fg}'
    padding: 32px 16px 24px
    typography: '{typography.pb-body}'
  plan-board-automation-rule:
    backgroundColor: '{colors.pb-surface-overlay}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 12px 16px
    shadow: '{shadows.pb-shadow-raised}'
  plan-board-power-up-card:
    backgroundColor: '{colors.pb-surface-overlay}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 16px
  plan-board-power-up-icon:
    backgroundColor: '{colors.pb-acc-blue-3}'
    textColor: '{colors.pb-acc-on-bold}'
    rounded: '{rounded.pb-r-8}'
    size: 40px
---

# Design System, the Plan board's home part

The Plan board's boards home, workspace pages, account settings, keyboard shortcuts dialog, Automation and Power-Ups (#2360, #2362): `pb-page-*`, `pb-tile-*`, `pb-home-*`, `pb-settings-*` and the other tokens of those screens, and their `plan-board-home-*`, `-workspace-*`, `-settings-*`, `-shortcuts-*`, `-automation-*` and `-power-up-*` components. A ticket on one of those screens edits this file, `scripts/plan-board-tokens.mjs` and the screen's stylesheet. The rules and where a new token goes are in `../DESIGN.md`.
