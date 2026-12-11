---
name: gtmworks Plan board Look
description: "The Plan board Add-on's part of the design system, Trello's look as its own named set of tokens and components, beside the shared system in DESIGN.md."
colors:
  # The Plan board's Trello look (#2351, ADR 0045 as amended by decision 0158): its own named set, read from
  # design-reference-plan-board/MEASURE.md section 01-board and shared/tokens.css. Sizes never change between themes.
  pb-board-bg: '#0079BF'
  pb-board-bg-dark: '#015486'
  pb-topbar-bg: '#005180'
  pb-topbar-bg-dark: '#1F1F21'
  pb-topbar-fg: '#FFFFFF'
  pb-topbar-fg-dark: '#A9ABAF'
  pb-topbar-hover: '#FFFFFF33'
  pb-topbar-hover-dark: '#CECED912'
  pb-topbar-pressed: '#FFFFFF52'
  pb-topbar-pressed-dark: '#E3E4F21F'
  pb-search-bg: '#FFFFFF33'
  pb-search-bg-dark: '#242528'
  pb-search-border: '#FFFFFF29'
  pb-search-border-dark: '#7E8188'
  pb-search-fg: '#FFFFFF'
  pb-search-fg-dark: '#CECFD2'
  pb-create-bg: '#FFFFFF33'
  pb-create-bg-dark: '#669DF1'
  pb-create-hover: '#FFFFFF5C'
  pb-create-hover-dark: '#8FB8F6'
  pb-create-fg: '#FFFFFF'
  pb-create-fg-dark: '#1F1F21'
  pb-logo-fg: '#FFFFFF'
  pb-logo-fg-dark: '#A9ABAF'
  pb-notif-bg: '#F87168'
  pb-notif-bg-dark: '#F87168'
  pb-notif-fg: '#1E1F21'
  pb-notif-fg-dark: '#1F1F21'
  pb-boardbar-bg: '#0000003D'
  pb-boardbar-fg: '#FFFFFF'
  pb-boardbar-hover: '#FFFFFF33'
  pb-boardbar-active-bg: '#DCDFE4'
  pb-boardbar-active-fg: '#172B4D'
  pb-share-bg: '#DCDFE4'
  pb-share-hover: '#C7CCD3'
  pb-share-fg: '#172B4D'
  pb-star-on: '#E2B203'
  pb-list-bg: '#F1F2F4'
  pb-list-bg-dark: '#101204'
  pb-list-fg: '#292A2E'
  pb-list-fg-dark: '#CECFD2'
  pb-list-fg-subtle: '#505258'
  pb-list-fg-subtle-dark: '#A9ABAF'
  # A panel laid over the board and its sunken side (#2361), Trello's overlay and sunken surfaces.
  pb-surface-overlay: '#FFFFFF'
  pb-surface-overlay-dark: '#2B2C2F'
  pb-surface-sunken: '#F8F8F8'
  pb-surface-sunken-dark: '#18191A'
  pb-text-danger: '#AE2E24'
  pb-text-danger-dark: '#FD9891'
  pb-text-subtlest: '#6B6E76'
  pb-text-subtlest-dark: '#96999E'
  pb-addlist-bg: '#FFFFFF3D'
  pb-addlist-hover: '#FFFFFF29'
  pb-addlist-fg: '#FFFFFF'
  pb-card-bg: '#FFFFFF'
  pb-card-bg-dark: '#242528'
  pb-card-fg: '#292A2E'
  pb-card-fg-dark: '#CECFD2'
  pb-card-hover-ring: '#388BFF'
  pb-card-hover-ring-dark: '#8FB8F6'
  pb-placeholder-bg: '#0B120E24'
  pb-placeholder-bg-dark: '#E3E4F21F'
  pb-hover: '#0515240F'
  pb-hover-dark: '#CECED912'
  pb-pressed: '#0B120E24'
  pb-pressed-dark: '#E3E4F21F'
  pb-btn-bg: '#0515240F'
  pb-btn-bg-dark: '#CECED912'
  pb-btn-hover: '#0B120E24'
  pb-btn-hover-dark: '#E3E4F21F'
  pb-btn-fg: '#505258'
  pb-btn-fg-dark: '#A9ABAF'
  pb-primary-bg: '#1868DB'
  pb-primary-bg-dark: '#669DF1'
  pb-primary-hover: '#1558BC'
  pb-primary-hover-dark: '#8FB8F6'
  pb-primary-fg: '#FFFFFF'
  pb-primary-fg-dark: '#1F1F21'
  pb-selected-bg: '#E9F2FE'
  pb-selected-bg-dark: '#1C2B42'
  pb-selected-fg: '#1868DB'
  pb-selected-fg-dark: '#669DF1'
  pb-danger-bg: '#C9372C'
  pb-danger-bg-dark: '#F87168'
  pb-danger-hover: '#AE2E24'
  pb-danger-hover-dark: '#FD9891'
  pb-danger-fg: '#FFFFFF'
  pb-danger-fg-dark: '#1F1F21'
  pb-focus: '#4688EC'
  pb-focus-dark: '#8FB8F6'
  pb-input-bg: '#FFFFFF'
  pb-input-bg-dark: '#242528'
  pb-input-border: '#8C8F97'
  pb-input-border-dark: '#7E8188'
  pb-divider: '#0B120E24'
  pb-divider-dark: '#E3E4F21F'
  pb-due-soon-bg: '#FBC828'
  pb-due-soon-fg: '#292A2E'
  pb-due-soon-fg-dark: '#1F1F21'
  pb-due-over-bg: '#C9372C'
  pb-due-over-bg-dark: '#F87168'
  pb-due-over-fg: '#FFFFFF'
  pb-due-over-fg-dark: '#1F1F21'
  pb-due-done-bg: '#5B7F24'
  pb-due-done-bg-dark: '#94C748'
  pb-due-done-fg: '#FFFFFF'
  pb-due-done-fg-dark: '#1F1F21'
  pb-check-done-bg: '#5B7F24'
  pb-check-done-bg-dark: '#94C748'
  pb-check-done-fg: '#FFFFFF'
  pb-check-done-fg-dark: '#1F1F21'
  pb-nav-bg: '#FFFFFF'
  pb-nav-bg-dark: '#18191B'
  pb-nav-active-bg: '#E9F2FE'
  pb-nav-active-bg-dark: '#1C2B42'
  pb-nav-active-fg: '#1868DB'
  pb-nav-active-fg-dark: '#669DF1'
  # The quick card editor (#2352): its scrim over the board, and its floating side buttons.
  pb-qe-overlay: '#00000099'
  pb-qe-overlay-dark: '#000000B2'
  pb-qe-btn-bg: '#F1F2F4'
  pb-qe-btn-bg-dark: '#2B2C2F'
  pb-qe-btn-hover: '#DCDFE4'
  pb-qe-btn-hover-dark: '#303134'
  pb-qe-btn-fg: '#292A2E'
  pb-qe-btn-fg-dark: '#CECFD2'
  pb-scroll-thumb: '#FFFFFF66'
  pb-scroll-thumb-dark: '#FFFFFF4D'
  pb-scroll-track: '#00000026'
  pb-scroll-track-dark: '#00000040'
  pb-list-scroll-thumb: '#8C8F97'
  pb-list-scroll-thumb-dark: '#63666B'
  # The open card (#2355): the right pane, the divider between its columns, the list chip over the cover, the round tools,
  # the warning banner, mentions, lozenges, the item and editor fills, and the blanket over the dimmed board.
  pb-card-pane: '#F0F1F2'
  pb-card-pane-dark: '#303134'
  pb-card-divider: '#D0D2D1'
  pb-card-divider-dark: '#46474A'
  pb-card-chip-bg: '#DDDEE1'
  pb-card-chip-bg-dark: '#4B4D51'
  pb-card-chip-hover: '#CBCDD1'
  pb-card-chip-hover-dark: '#5A5C61'
  pb-card-tool-bg: '#FFFFFF'
  pb-card-tool-bg-dark: '#242528'
  pb-card-tool-hover: '#F0F1F2'
  pb-card-tool-hover-dark: '#2B2C2F'
  pb-card-tool-fg: '#292A2E'
  pb-card-tool-fg-dark: '#CECFD2'
  pb-card-cover-navy: '#041D51'
  pb-card-on-cover: '#FFFFFF'
  pb-card-btn-ring: '#0B120E24'
  pb-card-btn-ring-dark: '#E3E4F21F'
  pb-card-progress: '#292A2E'
  pb-card-progress-dark: '#CECFD2'
  pb-card-progress-done: '#5B7F24'
  pb-card-progress-done-dark: '#94C748'
  pb-card-warn-bg: '#FFF7D6'
  pb-card-warn-bg-dark: '#533F04'
  pb-card-warn-fg: '#533F04'
  pb-card-warn-fg-dark: '#F5E989'
  pb-card-warn-stripe: '#F8E6A0'
  pb-card-warn-stripe-dark: '#5F4A08'
  pb-card-mention-bg: '#0515240F'
  pb-card-mention-bg-dark: '#CECED912'
  pb-card-mention-fg: '#505258'
  pb-card-mention-fg-dark: '#A9ABAF'
  pb-card-highlight: '#E9F2FE'
  pb-card-highlight-dark: '#1C2B42'
  pb-card-item-hover: '#0515240F'
  pb-card-item-hover-dark: '#CECED912'
  pb-card-blanket: 'rgb(0 30 48 / 0.96)'
  pb-card-blanket-dark: 'rgb(0 21 33 / 0.96)'
  # The Inbox panel's blue wash (#2359), top and bottom (design-reference-plan-board/c/inbox-planner.html,
  # shared/views.css's --vw-inbox-a and --vw-inbox-b).
  pb-inbox-a: '#EEF4FE'
  pb-inbox-a-dark: '#1C2B42'
  pb-inbox-b: '#D8E6FC'
  pb-inbox-b-dark: '#16243A'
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
  pb-input-hover: '#F8F8F8'
  pb-input-hover-dark: '#2B2C2F'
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
  # The popovers and the Share dialog (#2353), read from the same reference: Trello's overlay surface, its title and
  # link, and the blanket behind a dialog.
  pb-pop-bg: '#FFFFFF'
  pb-pop-bg-dark: '#2B2C2F'
  pb-pop-title: '#505258'
  pb-pop-title-dark: '#A9ABAF'
  pb-link: '#1868DB'
  pb-link-dark: '#669DF1'
  pb-blanket: '#050C1F75'
  pb-blanket-dark: '#10121499'
  pb-sunken-bg: '#F1F2F4'
  pb-sunken-bg-dark: '#22272B'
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
  pb-font:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  pb-body:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  pb-board-name:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 16px
    fontWeight: 653
    lineHeight: 32px
  pb-list-name:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  pb-logo:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 17px
    fontWeight: 700
    lineHeight: 24px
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
  pb-button:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  pb-card-title:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 28px
    fontWeight: 653
    lineHeight: 32px
  pb-card-title-narrow:
    fontFamily: '"InterVariable", "Inter", var(--font-arabic), ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 653
    lineHeight: 24px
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
  pb-card-dialog-w: 1080px
  pb-card-main-w: 620px
  pb-card-cover-h: 160px
  pb-card-cover-narrow-h: 116px
  pb-card-top: 48px
  pb-card-bottom: 80px
  pb-panel-h: 56px
  # The Inbox and Planner panels (#2359), and the Switch boards popover, at Trello's measured widths.
  pb-inbox-w: 274px
  pb-planner-w: 402px
  pb-switch-w: 400px
  pb-inbox-add-h: 36px
  # The Switch boards popover's rows, head, search and tile (#2359), and the Planner's hour.
  pb-switch-row-h: 48px
  pb-switch-input-h: 36px
  pb-switch-thumb-w: 40px
  pb-switch-thumb-h: 32px
  pb-planner-hour-h: 48px
  pb-settings-side-w: 296px
  pb-settings-content-w: 1144px
  pb-shortcuts-w: 674px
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
  pb-pop-content-w: 280px
  pb-pop-dates-w: 270px
  pb-pop-cal-h: 292px
  pb-pop-field-w: 90px
  pb-pop-field-h: 36px
  pb-pop-row-h: 40px
  pb-pop-cell-w: 54px
  pb-pop-cell-h: 36px
  pb-pop-tile-w: 50px
  pb-pop-tile-h: 32px
shadows:
  pb-shadow-raised: '#1E1F2140 0px 1px 1px, #1E1F214F 0px 0px 1px'
  pb-shadow-raised-dark: '#00000000 0px 0px 0px 1px, #01040480 0px 1px 1px, #01040480 0px 0px 1px'
  pb-shadow-overlay: '#1E1F2126 0px 8px 12px, #1E1F214F 0px 0px 1px'
  pb-shadow-overlay-dark: '#BDBDBD1F 0px 0px 0px 1px, #0104045C 0px 8px 12px, #01040480 0px 0px 1px 1px'
components:
  # The Plan board's Trello look (#2351): the board's own components, measured from design-reference-plan-board.
  plan-board-topbar:
    backgroundColor: '{colors.pb-topbar-bg}'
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
  plan-board-add-card:
    backgroundColor: transparent
    textColor: '{colors.pb-list-fg-subtle}'
    rounded: '{rounded.pb-r-8}'
    padding: 6px 12px 6px 8px
    height: 32px
    typography: '{typography.pb-button}'
  plan-board-bottom-bar:
    backgroundColor: '{colors.pb-nav-bg}'
    textColor: '{colors.pb-list-fg}'
    rounded: '{rounded.pb-r-12}'
    padding: 6px
    shadow: '{shadows.pb-shadow-overlay}'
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
  plan-board-create-popover:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-page-text}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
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
  # The open card (#2355): its dialog, each section of it and the box a comment is written in, measured from
  # design-reference-plan-board/b/card.html and MEASURE.md section 10-card-back.
  plan-board-card-dialog:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-12}'
    padding: 0px
    shadow: '{shadows.pb-shadow-overlay}'
    typography: '{typography.pb-body}'
  plan-board-card-section:
    backgroundColor: transparent
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-4}'
    padding: 0px
    typography: '{typography.pb-body}'
  plan-board-card-composer:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-btn-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 6px 12px
    height: 36px
    shadow: '{shadows.pb-shadow-raised}'
    typography: '{typography.pb-body}'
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
  # The list menu, the card composer and the quick editor (#2352), measured from design-reference-plan-board a/list-menu.html
  # and a/composer.html: a 304 px popover on Trello's raised overlay shadow, and its 32 px menu rows.
  plan-board-popover:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
  # The open card's popovers (#2356): the shared 304 px surface and its 48 px head, measured from
  # design-reference-plan-board/b/card-popovers.html and MEASURE.md sections 11 to 18.
  plan-board-card-popover:
    backgroundColor: '{colors.pb-pop-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    width: 304px
    shadow: '{shadows.pb-shadow-overlay}'
    typography: '{typography.pb-body}'
  plan-board-card-popover-head:
    backgroundColor: transparent
    textColor: '{colors.pb-pop-title}'
    padding: 8px
    height: 48px
    typography: '{typography.pb-body}'
  plan-board-menu-item:
    backgroundColor: transparent
    textColor: '{colors.pb-card-fg}'
    padding: 6px 12px
    height: 32px
    typography: '{typography.pb-body}'
---

# Design System, the Plan board's part

The Plan board's own part of the design system (ADR 0053). `DESIGN.md` at the repo root keeps the shared system: the colours, type, spacing, radii, shadows and motion every screen draws with, and the rules that hold everywhere. This file keeps what belongs to the Plan board alone: its Trello look as the `pb-` tokens and the `plan-board-` components in the front matter above, and the rules below. A ticket on a Plan board screen edits this file (and the stylesheet and the generator named below), never `DESIGN.md`, so it never conflicts with a ticket on another screen. A value the Plan board shares with the rest of gtmworks stays in `DESIGN.md` and is read by its `gw-` name (`scripts/plan-board-tokens.mjs` lists each).

**Where the values live.** The front matter above is the one source of the Plan board's values, as `DESIGN.md`'s is of the shared ones (#808). `node scripts/plan-board-tokens.mjs write` writes `addons/plan-board/public/tokens.css` (every `pb-` token as `--pb-<name>` on `:root`, with the shared values it reads) and `addons/plan-board/label-colours.mjs` from the two front matters; `check` fails when either differs. `lib/design-tokens.mjs` holds the shared part only, so a change to a Plan board token rewrites neither it nor the shared `DESIGN.md`. A name here that starts with `pb-` is a token; a component here starts with `plan-board-` and is read from the drawn page by `tests/design-components.spec.ts` like the shared ones. The dark value of a token is the same name with `-dark`; sizes never change between themes.

**Where a new token goes.** A new Plan board colour, size, radius, type or shadow is a `pb-` entry in this file's front matter, a line in `scripts/plan-board-tokens.mjs` naming its `--pb-` property, and the stylesheet that uses it under `addons/plan-board/public/`. A value that is not the Plan board's own (the whole product would use it) goes in `DESIGN.md` instead.

**The Map Ground Rule.** The earth is not mirrored in Arabic, so the Plan board's map tiles and pins are placed from the map's top left (`addons/plan-board/public/map.css`), while its buttons and attribution keep to inline-start and inline-end, as `DESIGN.md`'s Logical Axis Rule asks everywhere else.
