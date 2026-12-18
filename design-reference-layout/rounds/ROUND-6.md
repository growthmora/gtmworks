# Round 6: a polish round (build, not a review)

Read `critique/round-5.md` in full first. Round 5 scored 7.6 (Philosophy 9, Hierarchy 7, Detail 7, Functionality 7, Innovation 8). This round fixes every item in its "What a 10 needs", "Fix", "Quick wins", "Missing" and "False claims" sections. New screens are out of scope: finish and harden what exists. Every rule from BRIEF.md and ROUND-2..5.md still holds (orange only for "waiting on you", no logo, type scale 11/12/13/14/16/20, 4 px grid, motion 120/180/260 ms with the two curves, transform and opacity only, one container per idea).

## A. Breaks first (each must work, proved by a click)

1. **Map pins.** Move map positions out of `GW.places` (the Location picker's array) into their own store, `GW.cardPlaces`. Also place every card whose Location was set in the card window. "n cards on the map · m with no location" must count real cards.
2. **Calendar "+ Add" on a day.** Store a real card detail (`C.d(id)`), and guard every read of `GW.cardDetail[id]` with `|| {}`. Adding a card on a day must show it on that day, with no console error, and the Calendar must keep drawing.
3. **`?filter=` everywhere.** A chosen filter writes `?filter=` to the address; opening the address applies it on load in Board, Table, Calendar, Timeline, Dashboard and Map, with a "Showing n of m cards" line and a Clear.

## B. The Viewer rule, in one place

4. One function, `GW.mayWork(agent)`, filters every list of Agent work for a Viewer: All conversations, Files, Numbers ("the Agents' work"), the Activity log, Search results, the Agents page. Nour (Viewer) must see no work of Copywriter, Ads Analyst or SEO Writer anywhere.
5. Hide Archive and Select several on conversations the person did not start, for a Viewer.

## C. Frames and hierarchy

6. **One page frame**: same max width, same left edge, same head height on every page. List pages centre a capped column or widen to 1,240 px, so 1440 has no dead right third. Templates uses the Boards frame (no bordered box around the gallery).
7. **Phone page heads**: at ≤ 720 px hide the page-head title wherever the top bar shows it; keep the actions row; the subtitle gets its own line.
8. **Map**: pins, a soft land colour, no river; sized to its content.
9. **Dashboard**: tiles flow into two columns at 1440; "Add tile" is a ghost tile in the grid; the line chart's plot has padding so the first and last labels stay whole.
10. **Calendar head**: the month shows once (keep the picker).

## D. Detail

11. **Timeline**: the today line starts under the header; a bar that starts before the window is clamped to the left edge with its title; at ≤ 720 px a label every second day.
12. **All conversations on a phone**: a fixed two-line row (title + meta left; time, status and ⋯ right); Archive inside ⋯.
13. **Run page, Earlier runs**: built from the routine's schedule (Wednesdays 16:00), newest first, the current run not repeated.
14. **Chats › Commands**: every `/command` in monospace, every description in the body face; descriptions wrap to two lines on a phone, never "…".
15. **Rules**: the "No Run now: it runs by itself when…" line once at the top, not under every rule.

## E. Missing homes (give each a working home)

16. **The private conversation page** (FEATURES 2a): a conversation row opens it, not Lead's chat. Head ⋯ with Copy session ID; the prompt rail; Allow once / Always allow; Rerun from this prompt; Retry, Undo, Rename this chat, Queue, Steer move here from the Team chat where they belong to a private conversation.
17. **The new-chat page** (FEATURES 2b): suggestion chips and "Continue from Claude Code or Codex".
18. **The folder picker** (FEATURES 1): "Whose work folder", "Open as a project", from the Projects "+".
19. **Sidebar**: "Older ones are in All conversations", the "Hidden · N" group, the Updates window, "Compare layouts".
20. **Switch accounts**: "Add another account", "Log out of all accounts"; Log out is a real confirm step, not a toast.
21. **Projects and Conversations view options**: Sort, Group and Filter really sort, group and filter.
22. **Mark all as read** clears the unread dots.
23. **Kanban task actions** (Specify, Decompose, → Review, Block, Unblock, Complete, Archive) change the task: it moves column or state, with Undo.
24. **Toast-only actions**: go through every `toastArg` button (118, 74 in `screens.js`). Each one either does its job in the prototype or is an honest outside link that says where it goes. None stays a bare "done" toast.

## F. Innovation

25. **Numbers act, not only report**: each tile carries one suggested next step from Lead ("Cost per lead rose 22 % on Meta — pause the 2 weakest ads?") with Approve, which lands in Inbox (and Decline).
26. **A sentence through Lead** on Map, Calendar and Timeline ("move all reels one week later"): a preview of the change, Apply, then Undo.

## G. How this round is checked (and written in NOTES.md "Round 6")

- The click-through adds an **overlap test**: text boxes that intersect other text boxes, at 1440 × 900 and 390 × 844. Fix everything it finds, and give the final count (target 0).
- Walk the click-through as each role (Omar, Mona, Karim, Nour) at both sizes, including every item above.
- Run every view (Board, Table, Calendar, Timeline, Dashboard, Map) with a `?filter=` address.
- 0 console errors across the whole walk.
- NOTES.md states only what was measured; line counts come from `wc -l`.
