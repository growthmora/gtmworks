# Round 9: a polish round (build, not a review)

Read `critique/round-8.md` in full first. Round 8 scored 8.8 (Philosophy 9, Hierarchy 9, Detail 9, Functionality 8, Innovation 9). This round fixes every item in its "What a 10 needs", "Fix", "Quick wins", "Missing" and "False claims" sections. Every rule from BRIEF.md and ROUND-2..8.md still holds, the role rules at the top of ROUND-8.md included.

The runner ends a run after 600 s with no output: never wait silently on a background job. Run each check in the foreground, in parts that finish within a few minutes, and print a progress line between parts.

## A. Writes, not only actions

1. **One write function.** Every field that saves itself (the card's custom-field `input`/`change` listeners, date and time inputs, descriptions, titles edited in place, any setting saved on change) goes through one write function that checks `GW.can`. A field the person may not change is drawn disabled with the reason, as the list and checkbox are. Fix 1: a Viewer can no longer change Length, Budget or Publish date.
2. **Per person is in the data.** Every read of `GW.notes` goes through one accessor that filters by `for`, so no action, now or later, sees another person's notes. `ntCardRead` clears only your own notes; the bell's card line counts only yours (Fix 2).
3. **Lead's dock for a Viewer** is read-only, like Team chat: no box, one line saying why (Fix 6).

## B. Hierarchy and detail

4. Kanban footer button: "Notify the paired phone" (ADR 0036) (Fix 5).
5. The bell on a phone: one line per card group, "Mark card read" as an icon button on the group's first notification (Fix 7).
6. Inbox's head counts what it lists ("4 waiting · 1 mention") (Fix 8).
7. Numbers, for someone who can't answer: "Waiting on Omar" sits next to the step, no empty block below it; the tiles shrink to their figures.
8. Team chat as a Viewer: a task card for an Agent they don't work with says "an Agent you don't work with", with no "Open the task" (Fix 9).
9. A disabled "Send picks" uses the disabled style every other button uses (outline, 50 % ink).

## C. Functionality

10. **Board join is observable.** Add a board Karim (Contributor) isn't on, e.g. "Partner webinars". Show that he joins it as a board Member, Nour (Viewer) only as an Observer or not at all, per the role rules.
11. **The leak test types and drags.**
    - A typing part: real keys into every enabled field, as each role. It must go red first on round 8's Length field, then 0.
    - A drag part: it must first prove that a drag moves something for a Contributor (a card between lists, a list, a Kanban task), then show 0 for a Viewer.
12. AGENTS-HERMES part 2: walk all rows again, row by row, and record works / held with ADR / partly in NOTES.md, with nothing left partly.

## D. Innovation

13. Lead reads time words as card filters: "due this week", "this month", "today", "overdue" (Fix 3). A word it can't read is named back to the person, and nothing is applied to every card by default.
14. Lead keeps destinations as destinations when a sentence holds two actions ("move Karim's reels to Review and add a QA checklist") (Fix 4).
15. Lead knows unassign ("remove Mona from …") and rename ("rename Triage to Inbox"), with the same preview, Apply and Undo.
16. Create a board with AI weighs the head noun over a "for …" qualifier ("Back-to-school campaign for our Excel course" is a campaign). It has stages for channels and seasons: YouTube → Ideas, Script, Shoot, Edit, Published; tax season → Deadlines, Guides, Reminders, Q&A (Fix 10).

## E. How round 9 is checked (written in NOTES.md "Round 9")

- The leak test: calls, clicks, typing and drags, all four roles, both sizes. Each new part goes red first, then 0. Run every part on the final code, not before the last fixes.
- The walk: all four roles, both sizes, with scroll positions. Every count 0, 0 console errors.
- Every claim in NOTES.md is measured on the final code. An unmeasured line is not written, or says "not measured".
