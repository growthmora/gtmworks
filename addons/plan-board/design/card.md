---
name: gtmworks plan-board-card part
description: "The Plan board's open card and its quick card editor: the card dialog's tokens and components."
colors:
  # The open card in the layout's look (#3703): its raised surface, gtmworks's --gw-bg-raise.
  pb-card-peek-bg: '#1E1E1E'
  # The quick card editor (#2352): its scrim over the board, and its floating side buttons.
  pb-qe-overlay: '#000000B2'
  pb-qe-btn-bg: '#2B2C2F'
  pb-qe-btn-hover: '#303134'
  pb-qe-btn-fg: '#CECFD2'
  # The open card (#2355): the right pane, the divider between its columns, the list chip over the cover, the round tools,
  # the warning banner, mentions, lozenges, the item and editor fills, and the blanket over the dimmed board.
  pb-card-pane: '#303134'
  pb-card-divider: '#46474A'
  pb-card-chip-bg: '#4B4D51'
  pb-card-chip-hover: '#5A5C61'
  pb-card-tool-bg: '#242528'
  pb-card-tool-hover: '#2B2C2F'
  pb-card-tool-fg: '#CECFD2'
  pb-card-cover-navy: '#041D51'
  pb-card-on-cover: '#FFFFFF'
  pb-card-btn-ring: '#E3E4F21F'
  pb-card-progress: '#CECFD2'
  pb-card-progress-done: '#94C748'
  pb-card-warn-bg: '#533F04'
  pb-card-warn-fg: '#F5E989'
  pb-card-warn-stripe: '#5F4A08'
  pb-card-mention-bg: '#CECED912'
  pb-card-mention-fg: '#A9ABAF'
  pb-card-highlight: '#1C2B42'
  pb-card-item-hover: '#CECED912'
  pb-card-blanket: 'rgb(0 21 33 / 0.96)'
typography:
  pb-card-title:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 28px
    fontWeight: 653
    lineHeight: 32px
  pb-card-title-narrow:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 653
    lineHeight: 24px
  # The layout's text inside the open card (#3703): 13 px on 19, for its sections, its comment box, its popovers and menus.
  pb-card-peek-body:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19px
  # The card's title in the layout's side peek and Open full (#3703).
  pb-card-peek-title:
    fontFamily: '"InterVariable", "Inter", "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
spacing:
  pb-card-dialog-w: 1080px
  pb-card-main-w: 620px
  pb-card-cover-h: 160px
  pb-card-cover-narrow-h: 116px
  pb-card-top: 48px
  pb-card-bottom: 80px
  # The card's actions menu (#2357), as the approved drawing's section 16-card-actions has it: a headless 232 px popover (no
  # title, no close, no side padding) 8 px under the Actions button, 12 px down to its first row; rows are 232 x 32, and the two
  # groups (Join to Watch, then Share, Hand to an Agent, #5150, and Archive) are 17 px apart.
  pb-card-menu-w: 232px
  pb-card-menu-top: 12px
  pb-card-menu-row-h: 32px
  pb-card-menu-sep-h: 17px
  # The card in the layout's look (#3703, design-reference-layout's .peek): the side peek is --pb-peek-w (600 px) at the
  # window's end; Open full fills the board, its comments a 360 px column and its main column at most 760 px wide.
  pb-card-side-w: 360px
  pb-card-full-max: 760px
  # Its head with no cover is 48 px; its data is a 116 px column of names beside their values; a long description folds at
  # 240 px; and a comment's full emoji grid is at most 320 px wide, its 36 px cells at most 220 px tall.
  pb-card-peek-head-h: 48px
  pb-card-data-label-w: 116px
  pb-card-fold-h: 240px
  pb-card-emoji-grid-w: 320px
  pb-card-emoji-cell: 36px
  pb-card-emoji-grid-h: 220px
rounded:
  # The side peek and Open full stand flush with the window's edges (#3703).
  pb-card-peek-r: 0px
shadows:
  # The side peek's edge over the board (design-reference-layout's --sh-panel).
  pb-card-shadow-peek: '#F5F5F51F 0px 0px 0px 1px, #00000073 -16px 0px 40px'
components:
  # The open card (#2355): its dialog, each section of it and the box a comment is written in, measured from
  # design-reference-plan-board/b/card.html and MEASURE.md section 10-card-back.
  plan-board-card-dialog:
    backgroundColor: '{colors.pb-card-peek-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-card-peek-r}'
    padding: 0px
    shadow: '{shadows.pb-card-shadow-peek}'
    typography: '{typography.pb-card-peek-body}'
  plan-board-card-section:
    backgroundColor: transparent
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-4}'
    padding: 0px
    typography: '{typography.pb-card-peek-body}'
  plan-board-card-composer:
    backgroundColor: '{colors.pb-card-bg}'
    textColor: '{colors.pb-btn-fg}'
    rounded: '{rounded.pb-r-8}'
    padding: 6px 12px
    height: 36px
    shadow: '{shadows.pb-shadow-raised}'
    typography: '{typography.pb-card-peek-body}'
  # The open card's popovers (#2356): the shared 304 px surface and its 48 px head, measured from
  # design-reference-plan-board/b/card-popovers.html and MEASURE.md sections 11 to 18.
  plan-board-card-popover:
    backgroundColor: '{colors.pb-pop-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
    typography: '{typography.pb-card-peek-body}'
  plan-board-card-popover-head:
    backgroundColor: transparent
    textColor: '{colors.pb-pop-title}'
    padding: 8px
    height: 48px
    typography: '{typography.pb-card-peek-body}'
  # The card's actions menu (#2357): its 232 px popover and its 32 px rows, with the same surface as the other popovers.
  plan-board-card-menu:
    backgroundColor: '{colors.pb-pop-bg}'
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-8}'
    shadow: '{shadows.pb-shadow-overlay}'
    typography: '{typography.pb-card-peek-body}'
  plan-board-card-menu-row:
    backgroundColor: transparent
    textColor: '{colors.pb-card-fg}'
    rounded: '{rounded.pb-r-4}'
    padding: 6px 12px
    height: 32px
    typography: '{typography.pb-card-peek-body}'
---

# Design System, the Plan board's card part

The open card and the quick card editor of the Plan board (#2355, #2352): the card dialog's pane, chips, round tools, warning banner, mentions, cover and title, as `pb-card-*` and `pb-qe-*` tokens and `plan-board-card-*` components. A ticket on the open card edits this file, `scripts/plan-board-tokens.mjs` and the card's stylesheet. The rules and where a new token goes are in `../DESIGN.md`; the board's own card (`pb-card-bg`, `pb-card-fg`, `pb-card-hover-ring`, `pb-card-w`) is there too.

## A table in a description or a comment (#5314)

- Drawn after a Task's: a grid of 1 px `pb-border-1` lines, 6 px by 12 px in each cell and 72 px at least, its head on `pb-btn2` in `pb-fw-semibold`, at the size of the words around it.
- Its box (`.table-box`, `styles/card.css`) scrolls sideways when the table is wider than the card; the card itself never does. A word is not broken to fit.

## The comment's @ list and Share's footer (#2940)

- The @ list's last line, which opens the board's Share (`.mention-share`, `styles/comments.css`), is set off from the people and Agents above it: a hairline (`pb-hairline`) over it, `pb-space-xs` above that, and its words in `pb-text-subtlest` at `pb-fs-xs`, behind the share icon.
- Share's footer (`.card-foot`, `card-popovers.css`) holds the card's number and "Added <date>" on one row that wraps, `pb-space-sm` apart, as Trello's does.
- In a window too low for the Dates box, Save and Remove (`.date-actions`, `card-popovers.css`) stay at its lower edge on the box's own surface, and the rest scrolls under them; a box with room is drawn without any of it showing (#5475).
- Share opened from the @ list sits over the open card (`.share-blanket.over-card`, `styles/share.css`), and gives the focus back to the comment when it closes.

## The content submitted for review (#5555, #5840)

- "Content" (`drawCardContent`, `public/page/content.js`, `public/content.css`) is a section of the open card after its attachments, only on a board that has a content reviewer or had one. A card with no channel and no version has it as "Content review", with one note and "Submit for review", which opens the first channel to write.
- One row picks the version: the present content first and pressed, called "Not submitted" once it says something no version does, then each older version by its number, the newest first. The pills are `pb-r-full` on a `pb-border-1` line, the pressed one `pb-list-fg` with `pb-card-bg` words. A card with one version and nothing written since has no row.
- Under it, what the version is now: its number at `pb-fs-xs` in `pb-text-3`, its state in `pb-fw-semibold` (accepted in `pb-ok`, changes requested or changed since in `pb-wait`, rejected in `pb-text-danger`), who answered and when, the reasons as chips on `pb-btn2` in the words they were given with (#5838), the note as written, and the comments, each with its number, its channel and what it is about: the words quoted, the picture with its number on the point, or the video and its second (#5839). An answer that asks for changes or rejects with none of them says "No reason was given". An older version is read whole and has no tools.
- Each channel (`public/page/content-channels.js`) is a box on a `pb-line-2` line at `pb-radius-lg`: its logo and name, its text as written, and its files as square tiles in their order. A tile opens the card's viewer among the channel's own files, a video with its player.
- "Edit" turns that one box into its form, in its place: platform (optional, "No platform" first; #5837), name, text, and the files, each with its two arrows and a cross; "Upload" and "Choose from this card" add more. It saves alone. What someone else saved in that channel meanwhile is shown under the form, on `pb-bg-sunken`, before it is replaced.
- "Submit for review" asks who checked it on the card itself, under the channels, not in a window.
- In a list whose rule sends to review (#5841), a card's front has one line under its badges at `pb-fs-xs` (`cardSent`, `public/page/sent-marks.js`, `public/entering.css`): "In review" in `pb-text-2`, its answer in that answer's colour, or "Not sent to review" with why in `pb-wait`. The open card's Content section starts with the same words when it was not sent. A card of any other list has no such line.
- Attachments shows only the files no version and no channel holds; the others are found under theirs.
- A channel that names its platform has the platform's logo before its name wherever it is named (`channelNamed`, `public/page/content-parts.js`): 16 px, the Add-on's own file under `public/platforms/`. The logo's label is the platform's name; on a channel called by that same name it is decoration, so the name is heard once. No logo is guessed from a name (#5837).
- A card's front, on the board and in Focus, shows the logos of its newest version's platforms, each once, among its badges (`platformsBadge`); a card with none has nothing new.
- On hold (#5556): "Put on hold" opens a box for the reason on the card itself, under the version, not a window; Escape and Cancel close it. While it is on hold the version says so, with the reason as written and who put it there, and "Take off hold" stands in the place of the other tools.

## The channels of a piece (#5556)

- "Another channel of…", the last row of the card's ⋯ menu, opens a popover to find the other card by its name or number (`public/page/pieces.js`). A joined card has the section "Channels of this piece": a row on `pb-btn-bg` for each other card, with its name, its channel and its number, which opens it, and "No longer a channel of it".
