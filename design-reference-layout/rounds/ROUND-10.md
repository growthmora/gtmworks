# Round 10: a polish round (build, not a review)

Read `critique/round-9.md` in full first. Round 9 scored 9.0, with every dimension at 9. This round fixes every item in its "What a 10 needs", "Fix", "Quick wins", "Missing" and "False claims" sections. Every rule from BRIEF.md and ROUND-2..9.md still holds, the role rules at the top of ROUND-8.md included.

The runner ends a run after 600 s with no output, and a sign-in can expire in a long run: never wait silently on a background job. Run each check in the foreground in parts that finish within a few minutes, print a progress line between parts, and write NOTES.md as you go so a cut run loses nothing.

## The rule this round settles (gtmworks's GLOSSARY.md)

A Viewer never starts or writes in a private conversation: "Any Member except a Viewer may start or write in one." A Viewer reads the Team chat and has no composer, pen or Stop. Make the dock, the conversation page, `#/chat/<agent>`, ⌘K and the seed agree: give c10 to Karim (Contributor), so Nour has no private conversation. Close every path by which a Viewer writes to an Agent.

## A. Philosophy

1. **Refusals name the real next step** (Fix 6), from one refusal function:
   - a Company Viewer: "Viewers read here. A Contributor or above changes cards.";
   - someone who can join: "Join the board to change it.", next to Join board;
   - a board Observer who isn't a Company Viewer: "An Admin can make you a member from Share."
2. **The write table refuses by default.** A self-saving field not in `GW.WRITE_FIELDS` or `GW.WRITE_PREFIX` needs `writer`. Personal settings pass only through a named allowlist: `pf.*`, appearance, keys, your own notification switches.

## B. Hierarchy and detail

3. Bell on a phone: one visible icon per notification. "Mark card read" goes in a trailing ⋯, or the single icon marks the card on the group's first notification (Fix 10).
4. Inbox's title says what is there: "Inbox · 1 mention" when nothing waits; "Waiting on you" only when something does (Fix 11).
5. Numbers, for someone who can't answer: the tile ends at the step line, with "Why" as a link on that line (Fix 12).
6. Nour's dock greeting ends at "I can see this board, 6 lists." (Fix 13).
7. The phone board name wraps or truncates with the full name in reach; its `aria-label` says it opens the board switcher.

## C. Functionality

8. **Notes keep their owner on write** (Fix 4): `OLDER` carries `for: 'omar'`; the accessor's `push` never restamps a note that has an owner (none means Omar).
9. **The oracle snapshots the whole store by id with its owner**, not only other people's notes, and **knows board membership**: a Contributor who isn't on a board changes none of its cards. Each goes red first, then 0.
10. **The twelve Missing items get a working home:**
    1. Skills page top bar: Add a skill.
    2. Reply cards: embed and diagram, with Load video / Load preview.
    3. The floating box moves by its grip and by arrow keys.
    4. Attachment tile: Put it back as text.
    5. Linked-conversation tile: drag a conversation into the box; Open the conversation.
    6. "Remove {command}" when a command clashes with attachments.
    7. Kanban bulk bar: Give to an Agent, with Reclaim first.
    8. Kanban bulk bar: Select all visible.
    9. Kanban task window: Continue after a failure.
    10. Kanban task window: Child results.
    11. Plan board key `@` opens the mention picker on the hovered or focused card.
    12. Touch press-and-hold drag on a phone for cards, lists, Kanban tasks and Calendar chips, with the Move popover kept as the other way.
11. The weak homes: "Send answer" answers in place in the task window; the New task form gets its Specifier field; the Power-Up admin portal is a real page in Settings › Add-ons.
12. The drag and typing parts stop when the BUILD line isn't the final build (no load race).

## D. Innovation: Lead reads what it is told, or says what it can't

13. Before choosing cards, look for any date word Lead doesn't read ("tomorrow", "next week", weekday names, a date). If one is found, name it back and show no Apply (Fix 1).
14. "except X" removes X's cards from the set, or is named back; it is never dropped (Fix 2).
15. A card named in the sentence wins over a label match ("the VAT reel" → "VAT deadlines reel"); a name that matches no card is said so (Fix 3).
16. Two-action sentences keep both actions ("give … to Mona and move it to Review") (Fix 7); a rename's new name ends at "and", and the rest is a second action (Fix 8).
17. "assign" means "give". Lead also reads the four core verbs in Egyptian Arabic (move, give, archive, label), as a person may type to it; the interface stays English.
18. Create a board with AI: "sale", "campaign", "launch", "channel" and "newsletter" are head nouns over "course"; a "for X" qualifier goes into the title or the brief, never into a card (Fix 9).

## E. How round 10 is checked (written in NOTES.md "Round 10")

- The leak test with the new oracle (whole store by id and owner, board membership): calls, clicks, typing, drags, all four roles, both sizes, each new part red first, then 0, on the final build.
- The walk: all four roles, both sizes, with scroll positions, all eight runs on the final build. Every count 0, 0 console errors.
- Every claim in NOTES.md is measured on the final build; anything else says "not measured".
