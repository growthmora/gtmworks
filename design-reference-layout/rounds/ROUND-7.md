# Round 7: a polish round (build, not a review)

Read `critique/round-6.md` in full first. Round 6 scored 8.2 (Philosophy 9, Hierarchy 8, Detail 8, Functionality 7, Innovation 9). This round fixes every item in its "What a 10 needs", "Fix", "Quick wins", "Missing" and "False claims" sections. Every rule from BRIEF.md and ROUND-2..6.md still holds. Functionality is the lowest score: do section A first and prove each item by a click as the wrong role.

## A. Roles: guard the action, not the button

1. **Switch accounts.** `GW.signedIn` starts as `[GW.me]`. Switching or adding an account asks for that account's password and signs in as that person; it never raises the current person's role. Karim clicking "Omar" must not become an Administrator.
2. **Every guarded action** sits in `GW.acts` behind its `GW.can(perm)` check, so keys, ⌘K, drag, the right-click menu and direct calls get the same refusal as a click. This includes board drag, Kanban keys, N then Enter, `agPause`, `memForget`, `auDeleteGo`, `nbYes`, `lvApply`, `projDeleteGo`, `importBoard`, `shInvite`, `shLink`, `shGuest`. Controls the role can't use render disabled with the reason.
3. **Ownership for every role.** `GW.ownConvo = c => (c.by || 'omar') === GW.me`. A non-owner (Manager and Member too) gets the read-only line on someone else's private conversation: no composer, no permission buttons, no Archive or Delete.
4. **Home › Export**: Administrators only; others get the refused note.
5. **Kanban for a Viewer**: no active task actions and no comment box.
6. **The two crashes**: switching to Viewer on `#/chats` (fallback sender `{ n: 'Someone' }` in `msg` and the task chip), and opening `#/kanban` as a Viewer (open no task the Viewer can't see).

## B. Philosophy and hierarchy

7. **One home per action** in the Kanban task window: keep the ⋯ menu or the Actions section, not both.
8. **One voice in the You menu**: "Your cards", "Your activity", "Your company views".
9. **One section style** across Home, Boards and Templates.
10. **Phone board head**: the filter line becomes the Filter button's count plus a Clear chip; Lead's box becomes a "Tell Lead" button that opens a sheet. Each view's content starts under 220 px.
11. **Private conversation phone head**: one row (back, face, status, ⋯), "Your prompts" inside ⋯.
12. **Numbers**: Lead's step on one line with Approve and Decline on the same row at the same height in every tile; the reason under a "Why" link; four equal columns filling the frame.

## C. Detail

13. Extend the walk: scroll every scrollable panel (card window, Settings sections, the dock) and audit each scroll position; switch roles on every route, not only on the board; open the app from every address as every role.
14. Fix what it finds, at least: the 10 phone card-window targets under 44 px (custom fields, attachment Open, checklist due chip, assignee face); the missing `list` icon; a private conversation waiting on a permission card shows "Waiting on you" in orange, not "Running".
15. Dashboard: bars for categories (no line); the donut uses distinct steps from the label palette.
16. Home › Reported content sorts by real date. Fix the "1 cards" plural.

## D. Functionality: working homes

17. **Search boxes** on Home › Boards and Your cards filter (redraw falls back to `app.update('body')`).
18. **Bulk actions**: Move and Copy open the move popover for all selected cards; Labels opens the label picker; Archive archives each card; the 20-card cap; Shift+Enter.
19. **Keys** (PLAN-BOARD-OPTIONS §6): every key the shortcuts dialog lists works on a hovered or focused card (L, M, D, C, S, T, V, Space, 1–9 and 0 for labels), Ctrl/⌘ C, X, V on cards, R to repeat, Shift+Z to redo; keys match `e.code` so they work on any keyboard layout. The shortcuts on/off switch works, and the Plan board setting is read.
20. **Mouse**: right-click menu on a card (quick edit) and on a list head (list menu); edge auto-scroll while dragging.
21. **Saving and error states**: refused save, a refused move put back, board missing, failed to load, the Live indicator's Reconnecting.
22. **§5**: "Show on Home" for a template shows it on Home; "Ask to join" sends a request the owner sees; the card embed page exists.
23. **Commands in a private conversation**: picking a command fills the box (`[data-cp-in], [data-nc-in]` in `insertCmd`); `/` text in `cpSend` goes through the same role check as `convo.js`.
24. **Private conversation page (FEATURES 2a)**: the title toggles a Details panel; project chip and wake-word ear; "Scroll to bottom" with a count; the cards Question, Artifact, Routine created, Task made, App sign-in, Rate limit, Stopped, Not sent, Branched from, Sub-agent; the archived line ("Writing in it brings it back"); the shelf (goal, to-dos, running) here too; the floating box; mic, Live voice, Stop, "@" references, "?" Quick help; "+" with everything FEATURES lists; the queue with Steer with this, Send next, Edit and Remove; "For the rest of this conversation" on the permission card; Edit on your own messages; Export makes a real file.
25. **New chat (2b)**: Details panel, the no-model notice, the new-agent gallery; Import with "It came from" and a session-file field.
26. **Bell**: per-card Mark all read and Show more.
27. **Workspace and account (TRELLO-GAPS)**: workspace visibility, Delete workspace (typed-name confirm); account page Reduce motion, Show suggested actions, Marketing emails, Cookie settings, board API tokens, Labs, Privacy; Guests split single-board and multi-board; workspace invite by email with a note; Help with a guide and a contact form. Inbox, Planner and Split screen get one held note with their reason (decision 0201: removed on purpose).
28. **Settings (FEATURES 5, AGENTS-HERMES 1.2–1.6)**: Find a setting opens the first match on Enter; the Agent Settings tab shows the save bar when Name changes; Apps with no match offers to add one; Engine › Open the Engine dashboard opens it.
29. **AGENTS-HERMES part 2**: walk all 110 rows yourself and give each one a working home or its ADR reason. List the result in NOTES.md.

## E. Innovation

30. **Create a board with AI** reads the description: the name and lists come from what was typed.
31. **Lead's sentence** changes labels, lists, members and due dates in one go ("give every overdue reel to Mona and move it to Review"), with the same preview, Apply and Undo, on every view.
32. **An approved Numbers step shows its progress** on the tile ("Lead paused 2 ads · CPL EGP 58 since").

## F. How this round is checked (written in NOTES.md "Round 7")

- The walk from round 6 plus item 13; all four roles at both sizes; role switches on every route.
- A **role-leak test**: as each role, call every guarded action by key, ⌘K, drag, right-click and direct call; count actions that succeed without the permission (target 0).
- Overlap, out-of-window, clipped, under 44 px (at every scroll position), page scroll and console errors: all 0.
- NOTES.md states only what was measured, and says what was not checked.
