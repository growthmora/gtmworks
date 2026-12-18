# Round 8: a polish round (build, not a review)

Read `critique/round-7.md` in full first. Round 7 scored 8.4 (Philosophy 9, Hierarchy 9, Detail 8, Functionality 7, Innovation 9). This round fixes every item in its "What a 10 needs", "Fix", "Quick wins", "Missing" and "False claims" sections. Every rule from BRIEF.md and ROUND-2..7.md still holds. Most items are small: do them all, then spend the rest of the round on the two test changes in E, which are what let the leaks and the cut lines through.

## Role rules (gtmworks's own, from its GLOSSARY.md; follow them exactly)

- **Company roles:** Administrator, Manager, Contributor, Viewer. Only Administrators and Managers pass a Review or an approval; Contributors and Viewers never do.
- **Private conversation:** private to the person who started it. Any Member except a Viewer may start one. Nobody else renames, archives, pins or writes in it, on any surface.
- **Team chat:** every Member who may talk to the Agent reads and writes in it. A Viewer reads it, has no composer, no pen and no Stop. Every message carries the name of the person who sent it (`GW.me`).
- **Board roles:** Admin, Member, Observer. A Company Viewer is at most an Observer on any board and can never join a board as more. A Company Administrator acts as Admin on every board.

## A. Roles: guard by default

1. **Guard by default.** In `r7-guard.js`, every `GW.acts` entry that writes data needs a permission. Only a short named allowlist of personal or navigation actions passes without one (`watch`, `shTab`, view switches, opening and closing panels). This closes `joinBoard`, `vote`, `cmDeleteGo`, `newBoard`, `asPers` and the other 524 actions outside the table.
2. **Join board** (Fix 1): a Company Viewer gets no button and is refused; a Contributor joins as a board Member.
3. **Ownership on every surface** (Fix 2): the sidebar ⋯ shows Rename, Archive and Pin only on your own conversations; All conversations the same; `sideRename`, `sideRenameGo`, `sideArchive`, `sidePin` follow the `own` rule.
4. **Comments** (Fix 3, 9): Edit and Delete only on your own comment (an Administrator may delete any); `cmDeleteGo` returns when the comment is not found.
5. **Team chat** (Fix 4): messages saved with `who: GW.me`; a Viewer has no composer.
6. **Approvals are addressed** (Fix 6, 7): each Numbers step and Inbox approval carries `for:` and who may answer it: the person asked, and Managers and above for money. Others see it read-only with "Waiting on Omar". Inbox shows only items `for === GW.me`; a mention reads "<who> mentioned you" only for the person mentioned.
7. **The person everywhere:** Vote and its label use `GW.me` (Fix 8).

## B. Hierarchy and voice

8. Numbers' step wraps to two lines on a phone, no ellipsis; the full sentence is the button's accessible name (Fix 11).
9. The phone Kanban task window fills to the tab bar, with its footer pinned at the bottom (Fix 12).
10. The desktop "Your prompts" rail hides below 3 prompts; it stays in ⋯ (Fix 22).
11. Home's side menu keeps one "Boards" (Fix 21).
12. "Notify home channels" says "Sent to the paired phone and the Activity tab" (ADR 0036), in the toast and the Activity line (Fix 13).
13. The permission card's buttons wrap on a phone (Fix 10).
14. Dashboard shows one count line: "Showing 4 of 16 cards · 12 tiles" (Fix 14).

## C. Functionality

15. Card keys give focus back to the card (Fix 15); Enter, the arrows and J/K work on a hovered card when none is focused (Fix 16).
16. `/loop` makes a routine with a shelf row and Stop; `/plan` shows a "Plan mode: waits for your OK" chip (Fix 17).
17. Settings › Members › Add member adds the row (Fix 18).
18. The bell's "Mark this card read" per card group (Fix 19).
19. Missing homes:
    - FEATURES line 74: the "tasks done" note on a conversation row.
    - FEATURES line 169: "Connect a new tool to an agent" in the + menu's Connect apps.
    - FEATURES line 187: "Add a link to it instead" after a failed send.
    - FEATURES line 213: the starter buttons Set priorities and Review a draft.
    - FEATURES line 246: the Inbox "Agent can't start" card with a way to Providers.
    - AGENTS-HERMES: "Auto-archive idle sessions" points to Agent › Settings › "Archive idle conversations"; "Sub-agent backends and routing" gets its list in Settings › Providers; "Editor integration (ACP) and the API server" gets Copy buttons for its commands and address.
    - TRELLO-GAPS: "Log out of all accounts" in the member menu; Company short name; a webhooks list next to Board API tokens; a line in board Visibility saying why there is no "Organization" level (gtmworks has nothing above a Company).
    - The panels the critique did not reach: walk them yourself and make every control work: Automation, Power-Ups, Background, Archived, Collections, Calendar sync, Email-to-board, the attachment viewer, each view's own controls.

## D. Innovation

20. Lead's sentence also archives, labels by person and edits checklists ("archive every card in Triage", "add the label Excel to Mona's cards", "add a QA checklist to every reel"), with preview, Apply and Undo. When Lead doesn't understand a sentence it says what it can do with it, not a date hint.
21. Create a board with AI takes its lists from the description's own nouns and stages ("Ramadan sale for the bakery" → Products, Offers, Ads, Orders), not the generic five.

## E. How round 8 is checked (written in NOTES.md "Round 8")

- **The leak test calls every `GW.acts` action** as each role, not only the table's, plus every visible button by a real click; a leak is any data change the role may not make. It must go red first with one guard removed, then 0.
- **The walk's "out" rule** checks against the visible edge of the nearest clipping ancestor and the window, no skip inside scrollers; a new check counts an ellipsis on an action or decision line. Both must go red first on round 7's two known cases (the permission card at 390, the Numbers steps), then 0.
- The rest of round 7's walk, all four roles at both sizes: every count 0, 0 console errors.
- NOTES.md states only what was measured, and what was not checked.
