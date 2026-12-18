# Round 2: fix round 1, then build the whole card and the board's menus

BRIEF.md still holds (decisions, colour rules, craft bar, motion). This file adds round 2. Work on the same `app/` and `system/`; do not restyle what already works.

## A. Fix everything in critique/round-1.md
All 7 Fix items and all 5 Quick wins, as written there.

## B. Fix these, found by looking at round 1
1. A teal focus ring frames the whole page when a screen opens (the `.page` element takes programmatic focus and shows `:focus-visible`). A ring shows only for keyboard focus on a control; programmatic focus on a region shows nothing.
2. "N more lists ›" floats in the middle of the board, under the lists, and with the dock open it sits on the last visible list's foot. Pin it to the board's right edge at the height of the list headers, never over a card or a list.
3. The bell's count is clipped by the window's top-right corner.
4. The Agent strip's state dots overlap the neighbouring face.
5. Lead's dock opens on Team. A question asked from beside a board would reach everyone. The dock opens on Private; Team is one press away and says who will read it.

## C. Build the rest of the card window (side peek and open full)
Every item of PLAN-BOARD-OPTIONS.md section 1 and FEATURES.md "Card detail window", "Floating bar", "Actions ⋯ menu", working at the depth round 1 gave Labels: Members, Labels (create and edit, 30 colours, colour-blind mode), Dates (calendar, start, due, time, repeats, 9 reminders), Checklist (add, copy from, items with assign and due, convert to card, hide checked), Attachments (file, link with preview, recent, viewer), Cover (half/full, colours, attachments, upload, photos, AI), Custom Fields (all five kinds), Location, Stickers, Votes, Move, Copy, Mirror, Merge, Make template, Share and more (print, JSON, link, QR, embed, card email), Archive and Delete, Watch, Power-Ups and Automation popovers, Ask Lead / AI acts with every state, comments (reactions, reply, edit, delete, link, Agent replies and Runs, @ mentions of people, Agents, cards and boards), description editor ("/" menu, emoji, images, conflict message), dictation, the compact band once the title scrolls away, the drop-files state.

Plus, from TRELLO-GAPS.md, give these a home in the card: a long description folds behind Show more / Show less; a text-style toolbar (Normal, H1–H3, more formatting, Clear formatting, Formatting help); Comment on an attachment; `@card` and `@board` mentions; an unread-notification badge on card fronts; a full emoji picker behind the 8 quick reactions; Attach search that also searches recent cards and links.

## D. Build the board's menus
- Board ⋯ menu: every panel of PLAN-BOARD-OPTIONS.md section 2 except Automation and Power-Ups (round 3): About, Visibility, Print and export, Settings, Background, Custom Fields, Labels, Stickers, Template, Calendar sync, Collections, Activity, Archived, Watch, Copy board, Email to board, Close and Delete, Report abuse. From TRELLO-GAPS.md: suggested Custom Fields (Platform, Publish date, Priority, Status, Risk, Effort), a label with no colour, Copy board's "Keep templates".
- List ⋯ menu and its panels (FEATURES.md "Lists": add card, copy, move, move all cards, archive all, sort, limit, watch, colour, collapse, archive list).
- The composer's "Create from template…" (pick a template card, "Create a new template").
- A board member's face opens a small card: name, role, View profile, Remove from board.
- The watching eye beside the board name when you watch the board.
- Visible confirmations: what today is only read to screen readers ("Card copied.", "Background changed.") shows as a short toast at the foot, with Undo where an undo exists (the 8 s "Press Z to undo" flag's place).

## E. Before finishing
Open every new popover and panel at 1440×900 and 390×844; check nothing overlaps, clips or leaves the window; Esc and focus return work; motion follows motion.css. Update NOTES.md (a "Round 2" section: what was fixed, what was built, what is still a placeholder) and the "Where everything went" screen.
