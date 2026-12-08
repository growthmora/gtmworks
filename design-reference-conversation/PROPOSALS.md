# Proposals: what group 3 needs that the system lacks

Nothing below was added to `tokens.css`. Each item is drawn in `3-steer-queue-shelf.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · Steer button** (`.composer__steer`). A 28px pill in the box, next to Send, shown only while a Turn runs and the box has words. It is drawn from the secondary-button tokens (`--gw-btn2-bg`, `--gw-btn2-ring`, `--gw-btn2-hover`) at 13px semibold. While a Turn runs, Send queues and Steer sends into the Turn.
2. **PROPOSED · Steer in the thread** (`.steer-in`). The person's bubble set inside the Agent's running Turn, where it landed, with a 12px "Steer" line under it. While it waits, it is faded to .72, as the product's queued and sending bubbles are, and reads "Steering · lands after this step".
3. **PROPOSED · Queue panel** (`.queue`, `.qrow`, `.qmenu`, `.qundo`). The pane surface with a hairline ring and `--gw-r-lg`. It has a one-line head ("N queued", the next message, Paused and Resume) and numbered rows, each with a ⋯ menu: Steer with this, Send next, Edit, Delete. Delete leaves an Undo line.
4. **PROPOSED · "Editing queued message" line in the box** (`.composer__ctx`). A 12px line inside the box, above the field, with Cancel. Send becomes Save (a check).
5. **PROPOSED · Shelf** (`.shelf`, `.srow`, `.sbody`, `.shelf-pill`). One surface titled "Mira's work", with Hide. It holds two-line rows for the goal, the to-dos, each background process, and the "Will resume…" note. Each row opens in place. Hidden, it becomes a small "Show Mira's work" pill.
6. **PROPOSED · State tag** (`.tag`). A 20px round chip on `--gw-bg-tertiary` with a mark and a word: Active, Waiting, Paused, Blocked, Done, Held, Next, Editing. Blocked uses `--gw-wait-bg` and `--gw-wait-text`.
7. **PROPOSED · Small buttons for in-place actions** (`.sbtn`, `.ibtn`). The 30px pill and its variants:
   - primary (`--gw-primary`) for Resume;
   - secondary (`--gw-btn2-*`) for Pause and Try again;
   - quiet (hairline ring) for Stop and Clear;
   - danger (red text with a hairline ring) for "Clear goal".

   There is also a 28px round icon button for Edit, Delete, ⋯ and Dismiss. The reply card's `.btn` is 36px, which is too tall for a shelf row.
8. **PROPOSED · Progress bar** (`.prog`). 56 × 4px, a track on `--gw-bg-active` and a fill in `--gw-text-1`, grown with `transform` on `--gw-dur-slow`. The system has none.
9. **PROPOSED · "Tasks completed" mark on a list row** (`.thread-item__done`). A 14px tick with 12px words, in the time's place.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

10. **PROPOSED · Icons added to `components/shell-icon.tsx`:**
    - `steer`: a bend to the end side;
    - `queue`: a dotted list;
    - `pause`;
    - `flag`: the goal;
    - `terminal`: a background process;
    - `checklist`: the to-dos;
    - `eyeOff`: Hide;
    - `sendNext`: an arrow up to a line;
    - `failed`: a ring with a cross;
    - `todoNow`: a half-filled ring;
    - `todo`: an empty ring.

    The product set has none of these.

## Token questions

11. **PROPOSED · A failure tint** (`--gw-danger-bg`, about 10% of `--gw-danger-text`). DESIGN.md says an error notice sits on a 10% tint of the destructive red (`.work-error`), but the gw set has no such token. I did not use a tint. A failed process says "Failed · exit code 1" in `--gw-danger-text`, with a ring-and-cross mark. If the system wants failed rows tinted, it needs this token.
12. **PROPOSED · A name for the running state's colour.** The working dot uses `--gw-accent`, as the product's `.dot--working` does. The shelf uses the same dot for a running process and an active goal. DESIGN.md's Neutral Canvas rule does not list "running" among the meanings a hue may carry. I suggest it records the accent's use for "working / running" as a named meaning.
13. **PROPOSED · Undo time.** Deleting a queued message leaves Undo for **6 seconds**. This is a timing, not a motion token, and the system has no rule for how long Undo stays. I suggest a single value for every Undo in the product.

## Behaviour to confirm

14. **PROPOSED · Stop pauses the queue.** After Stop, queued messages do not start on their own. Resume or Send next starts them. This is a product rule, not only a look.
15. **PROPOSED · Stop pauses an active goal**, so the goal does not start the next Turn by itself right after the person stopped one.
16. **PROPOSED · Keyboard:** Enter queues while a Turn runs; Ctrl or Cmd + Enter steers.

---

# Proposals: round 2, group 5

Nothing below was added to `tokens.css`. Each item is drawn in `5-reading-a-reply.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · Thinking line** (`.think`, `.think__live`, `.think__body`):
   - While it streams: “Thinking” and the newest three lines, faint.
   - When it ends: a fold in the `.steps__toggle` style, “Thought for 12s” or “Thought briefly” (under 2 seconds).
   - Opened: the full text in `--gw-text-3` along the Steps' thin line.
2. **PROPOSED · A Step that opens** (`.step__row`, `.sdet`, `.fld`, `.links`):
   - The product's Step line becomes a button with a chevron.
   - Opened, it shows a plain sentence, then the fields for its kind (query, links, path, command, output, code), then “Arguments and raw answer”, then the tool's name and duration.
   - A Step with no label shows the tool's name as code (`.step__tool`).
3. **PROPOSED · Running, Failed and Stopped Steps.** The product has Done and Skipped.
   - Running: a teal breathing dot and “Running”.
   - Failed: a red ring and the red word “Failed”.
   - Stopped: the Skipped dot and “Stopped”.
4. **PROPOSED · Copy, and “Copied”** (`.copy`): a 24px pill (“Copy” with an icon). It turns to “Copied” with a tick on `--gw-bg-active` for 2 seconds, or “Not copied” when the browser refuses.
5. **PROPOSED · Markdown in a reply** (`.bubble--md`, `.md`, `.mdblock`, `.flink`). Today a reply is plain text with links (`app/conversation-thread.tsx`).
   - Headings at 17 and 15, and lists.
   - Inline code on `--gw-bg-tertiary`.
   - Tables, code and terminal output in a framed block on `--gw-bg-sidebar`, with a name and Copy.
   - A file link as an in-text button that opens the file's preview.
6. **PROPOSED · The Turn card frame** (`.tcard`): the pane fill, a hairline ring, `--gw-r-lg`, and a 32px icon tile, title and small line. It is shared by the sub-agent card, the “files changed” card, the artifact card, previews and embeds. The Engine's question and permission cards keep the product's `.reply-card`.
7. **PROPOSED · Sub-agent card** (`.relay`): the sub-agent's face and name, “Sub-agent for Mira”, the task, the last three relayed lines (the newest in full ink with a caret), “Show all N lines”. Done, it shows the result and “What Juno did”.
8. **PROPOSED · “N files changed” card** (`.flist`, `.diffn`): the count, new and edited, and the + and − lines, folded and opened.
9. **PROPOSED · Artifact card**: “Generating… N lines” over a three-line placeholder (`.sk`, breathing), then the file's name and size, a version badge (the product's `.badge`, “v2”) and Open.
10. **PROPOSED · In-thread previews** (`.pvc`, `.pmini`):
    - a file's first part, fading, with Show all and ×;
    - a page from the Agent's work folder, drawn small.
11. **PROPOSED · Embed with consent** (`.gate`):
    - Before consent: where it comes from, “Nothing loads from there until you choose to”, a Load button, and “Open link” in the head.
    - The content's shape is kept so nothing jumps.
    - After consent: the diagram (`.flow`), the video poster (`.vid`) or the link card (`.lcard`).
12. **PROPOSED · The fold** (`.bubble.is-folded`, `.fold-btn`): eight lines fading, then “Expand message” and “Collapse message”.
13. **PROPOSED · Compacted line** (`.compacted`): one quiet pill, “A message here was compacted to save room. It can no longer be shown.”
14. **PROPOSED · A question of several parts** (`.qpart`, `.qfoot`, `.qsegs`), built on the product's `.qcard` and `.opt`:
    - numbered parts, each with its own Skip, and “Answer it” to undo a skip;
    - progress bars and “2 of 3 answered”;
    - “Confirm and continue”, off until every part is answered or skipped;
    - the answered state shows what Mira picked for a skipped part.
15. **PROPOSED · Four permission choices** (`.perm-acts`, `.perm-note`). The product offers three; the brief adds “For the rest of this Conversation”.
    - Two to a row on a desktop, one to a row on a phone, “Allow once” solid.
    - For a Contributor, the line “Always allow is for Managers and Administrators.”
    - New outcome words: “Allowed for the rest of this Conversation” (new message keys, in both catalogues).
16. **PROPOSED · Waiting line under the reply** (`.dot--wait`, `.activity__t--wait`): while a question or permission waits, the live line reads “Waiting for your answer(s)” in `--gw-wait-text`, with the product's `--gw-wait` dot, and does not breathe.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

17. **PROPOSED · Icons added to `components/shell-icon.tsx`:**
    - `copy`, `link`, `external` (open in a new tab);
    - `thought` (a bulb, for thinking);
    - `diff` (a file with a plus, for files changed);
    - `lock` (consent);
    - `diagram`, `video`, `globe`, `page`, `table`, `code`;
    - `expand` and `collapse` (the fold);
    - `skip`, `clock`.

    The product set has none of these.

## Token questions

18. **PROPOSED · Terminal colours.** The system has no terminal palette. I mapped terminal colours onto meanings it already has:
    - green to `--gw-accent`;
    - yellow to `--gw-wait-text`;
    - red to `--gw-danger-text`;
    - dim to `--gw-text-3`;
    - bold to `--gw-text-1` at 600.

    Blue, magenta and cyan have no home: they fall back to the text colour. If terminal output should keep all eight colours, the system needs eight `--gw-term-*` tokens, light and dark, checked for contrast on `--gw-bg-sidebar`.
19. **PROPOSED · A code face.** Code, paths and output use the system monospace stack, as group 3's `.code` does. DESIGN.md names Paper Mono for Paperclip's screens, but the gw set has no `--gw-font-mono`. I suggest one.
20. **PROPOSED · “Copied” time.** “Copied” stays for **2 seconds**. Like group 3's Undo time, this is a timing the system has no rule for.

## Behaviour to confirm

21. **PROPOSED · Thinking under 2 seconds reads “Thought briefly”.**
22. **PROPOSED · Steps fold when the reply lands**, and show their count and total time (“7 steps · 38 sec”).
23. **PROPOSED · Consent is per embed**, each time. There is no “always load from this site” yet: that would be a per-person setting, and it needs a decision on where it lives.
24. **PROPOSED · A sub-agent's face.** The card shows Juno because the sub-agent here is an Agent of the Company. If the Engine's sub-agent is only a helper of Mira's with no Agent of its own, the card shows Mira's face with the task as its name.
25. **PROPOSED · Skipping a part of a question lets the Agent pick it.** The answered card says what was picked.

---

# Proposals: round 3, group 2

Nothing below was added to `tokens.css`. Each item is drawn in `2-commands-skills-search.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · One “/” list for Commands, Skills and Agents** (`.menu.sugg`). The product's suggestion list (`.menu`, `.menu__label`, `.menu__item`, `.menu__hint .menu__code`), with:
   - a “Most used” group first when nothing is typed after “/”;
   - the groups Commands, Skills and Agents, in that order;
   - a 400px width, against the “+” menu's 288px, so a row holds its name, one line and its code;
   - a sticky foot with the keys, and an empty state (`.menu__empty`).
2. **PROPOSED · Arguments after a command** (`.menu__syn`): a line with the code and what to write, then suggestions, or a choice with a tick on the current one (`/model`).
3. **PROPOSED · Match mark** (`.hl`): the typed letters in semibold with a 1px underline, in the list and in search. No colour.
4. **PROPOSED · Chips in the message** (`.rchip`, `.rchip-set`, `.boxchips`, `.msg-refs`):
   - a reference is a filled pill on `--gw-bg-tertiary`, with its kind's mark or the Agent's face, its name and ×;
   - a Skill chip says “Skill” before its name;
   - an attachment is the same pill, outlined, with a paperclip;
   - in the box they sit in a row above the words, and in a sent message above the bubble.
5. **PROPOSED · The chip's card and sheet** (`.refcard`, `.sheet`, `.cbody`). On a desktop it opens on hover and on focus, and stays open when pressed. It holds a 32px tile, the name, what it is and where it lives, then View and Open (and Remove in the box). On a phone it is a bottom sheet with 44px buttons.
6. **PROPOSED · View in place** (`.viewer`): a file's first lines, a folder's files, an image's drawn frame at its size, or a link's address with “Nothing loads from … until you open it”. On a phone it is a bottom sheet.
7. **PROPOSED · The line in the box for a command that cannot go** (`.composer__ctx--block`). It reuses group 3's “Editing queued message” line, with a lock or an alert mark:
   - “Only Administrators can make a new agent.” with “Remove /agent”;
   - “A command cannot be sent with an attachment.” with “Remove the file”.
8. **PROPOSED · Quick help** (`.menu.qhelp`, `.hrow`): opened by “?” alone in the box, or from “+”.
   - Left column: what “/”, “@” and “?” do, then the Role's commands as buttons.
   - Right column: the keys. On a phone the keys are left out.
9. **PROPOSED · Key caps** (`.kbd`): 20px, `--gw-r-xs`, on `--gw-bg-tertiary` with a hairline, 12px in the UI face.
10. **PROPOSED · The one search box** (`.pal`):
    - a 640px dialog over a scrim, 88px from the top; a full sheet with Cancel on a phone;
    - empty: Recent and one line;
    - results in four fixed groups (Conversations, Views, Actions, Settings), up to four each, on 44px rows with a 28px tile;
    - no result: a sentence, “Ask Mira about …” and “Clear search”;
    - a key foot on a desktop.
11. **PROPOSED · A command's line in the thread** (`.turn--note .turn-note`): one centred pill on `--gw-bg-subtle`, such as “/goal · Goal set: …”. A command that runs is not shown as the person's message.
12. **PROPOSED · Plugin banner** (`.plug-banner`): above the box, in the pane-and-hairline frame of group 3's strip. It has a title, one line, “From <plugin> · plugin”, one secondary action and ×.
13. **PROPOSED · Plugin action pill** (`.plug-pill`): a 28px outlined pill beside the box's controls, with the plug mark and a short label. Pressed, it opens a small card that names the plugin and shows its answer.
14. **PROPOSED · Plugin row in “+”**: below the product's own rows, with “From <plugin> · plugin” as its second line.
15. **PROPOSED · Confirmation line** (`.toast`): a pill near the top of the Conversation for 2.8 seconds. Here it is used only to say where Open would go.

## New icons

16. **PROPOSED · `help`**: a ring with a question mark, for Quick help. The product's `ask` is a speech bubble with a question mark, which means “waiting on you” on a board Card.
17. **PROPOSED · `enter`**: a return arrow. Drawn, but the key caps show “↵” as text instead.
18. Every other icon here is already in `components/shell-icon.tsx`: `slash`, `at`, `image`, `folder`, `plug`, `clip`, `gear`, `eye`, `spark` (Skill), `bolt` (tool), `book`, `userPlus`, `open`, `alert`, `lock`, `search`.

## Token questions

19. **PROPOSED · Menu widths.** The product's composer menu is 288px. This group adds 400px for the “/” and “@” list, 540px for Quick help and 640px for search. The system has `--gw-chat-col` (620) and `--gw-details-w` but no popover or dialog widths. I suggest `--gw-menu-w`, `--gw-menu-w-wide` and `--gw-dialog-w`.
20. **PROPOSED · Toast time.** The confirmation line stays for **2.8 seconds**. Like group 3's Undo and group 5's “Copied”, this is a timing the system has no rule for.

## Behaviour to confirm

21. **PROPOSED · Agents move from “@” to “/”.** Today “@” calls an Agent (`mentionSuggestions`, `mentionedAgent`). The brief puts Agents under “/” and gives “@” to files, folders, links, images and tools. That changes `lib/composer-mentions.mjs`, the “+” menu's “Call an agent” section and how `mentionedAgent` finds the called Agent (a chip, not “@Name” in the words).
22. **PROPOSED · More Commands, by Role.** The product has one, `/agent`, for Administrators. This file draws `/goal`, `/compact`, `/title` and `/new` for everyone, `/model` for Managers and up, and `/agent` for Administrators. Each new command needs its Engine side and its message keys in both catalogues.
23. **PROPOSED · A command the Role does not allow is absent from the list, and blocked with a line when typed in full.** Not greyed out.
24. **PROPOSED · Commands only run from the start of the message.** A “/” later offers Skills and Agents only.
25. **PROPOSED · A command cannot be sent with an attachment.** Send is off until the file is removed or the command is.
26. **PROPOSED · Chips sit above the words, not inside them.** Chips inside the sentence would need the box to become a rich text field instead of a textarea. That is a larger change, and it affects dictation, paste and the draft that is restored.
27. **CHANGED · Search looks inside messages too** (Omar, 2026-12-07, decision 0144; #1551): the one search box lists the person's own Conversations found under “In messages”, by the Engine's own full-text search over its sessions, with the matched snippet; names are still matched as before. No index is kept in gtmworks: the Engine does the search, gtmworks cuts the answer to the person's own Conversations. Team chats are not searched.
28. **PROPOSED · Ctrl K / ⌘ K is taken by gtmworks** for its search everywhere in the app, including inside the box.
29. **PROPOSED · Plugins may add exactly three things around the box**: a banner above it, rows in “+” below the product's own, and pills beside its controls. Each must show its plugin's name, and a banner can always be dismissed.


---

# Proposals: round 4, group 6

Nothing below was added to `tokens.css`. Each item is drawn in `6-acting-on-a-message.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · The row under a message** (`.msg-acts`, `.mact`).
   - **Buttons:** 28px round icon buttons in `--gw-text-2`, with a name as a tooltip. A text variant (`.mact--text`) holds “Copy full response”.
   - **Desktop:** faint (.45) at rest and full under the pointer or the focus. Always full under the latest reply and on a message with versions.
   - **Phone:** shown under the latest reply and a tapped message only, at 36px inside a 44px press area.
   - **The confirmation is the button itself:** “Copied” or “Full response copied” on `--gw-bg-active`, with a tick. “Not copied” is in `--gw-danger-text`, with a cross.
2. **PROPOSED · The version switcher** (`.vers`): “‹ 2 of 2 ›” at the start of the row, with two 24px arrows and the count in tabular figures. An arrow with nowhere to go is shown in `--gw-text-4` and is off. The same part is used for a reply and for a person's message.
3. **PROPOSED · The editor in place** (`.editbox`): the bubble becomes a pane box at the bubble's width (`--gw-r-bubble`, a `--gw-border-1` hairline, `--gw-shadow-composer`). It holds the words, one line on what happens to the later replies, then Cancel (quiet) and “Rerun from this prompt” (primary, off until the words change).
4. **PROPOSED · The reaction picker** (`.rx-pick`, `.rx-opt`): six choices, each a 20px mark over its name. It is a 408px popover over the row on a desktop and a sheet in three columns on a phone. The pressed choice is on `--gw-bg-active` with a `--gw-border-1` ring.
5. **PROPOSED · The reaction chip** (`.rx`): 28px, on `--gw-bg-tertiary`, with a mark and a word.
   - Yours has a `--gw-border-1` ring. Under the pointer or the focus, its mark turns into a cross and “Press to remove” shows above it.
   - The Agent's chip starts with its 16px face and cannot be pressed.
6. **PROPOSED · The branch confirm** (`.dlg`): a 440px dialog over the scrim (`--gw-r-lg`, `--gw-shadow-modal`), with a tile, a question, what is carried over on a `--gw-bg-subtle` list, “This Conversation stays as it is”, then Cancel and Branch. On a phone it is a sheet.
7. **PROPOSED · The branch lines.**
   - In the new Conversation: group 2's centred note pill, with the branch mark, “Branched from **…** · at Mira's 10:42 reply” and “Open the original”.
   - In the original: a quiet 12px line under the reply, with “Open the branch”.
8. **PROPOSED · The retry line** (`.retry`): a pill on the pane with a hairline ring, the clock mark, “Mira ran out of usage · Retrying at 3:10, in 12m” and Cancel. Under it is a 12px line in the product's words for the reset. When the retry is cancelled, the product's own `.note` line with “Try again” takes its place.
9. **PROPOSED · A streaming caret** (`.caret`): a 2px bar in `--gw-text-1` at the end of the words being written, breathing as the working dot does.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

10. **PROPOSED · Icons to add to `components/shell-icon.tsx`:**
    - `regen`: an open circle with an arrow, for Regenerate and the editor's line;
    - `branch`: two lines leaving one;
    - `react`: a face with a plus;
    - `prev` and `next`: chevrons for the version switcher. The product's `chevron` points to the start side for right-to-left, so these are separate and flip with `[dir="rtl"]`;
    - `good` (thumb up), `notRight` (thumb down, the same shape turned over) and `love` (a heart), for reactions.
11. Already in the product: `eye` (Looking, and the view-only line), `bulb` (Idea), `pencil` (Edit) and `passed` (Done, from group 3's set).

## Token questions

12. **PROPOSED · Reaction meanings in colour.** The chips are grey on purpose: the system has no colours for good or not right outside a failure's red. If reactions should carry a hue, they need their own tokens, and each one would still need its word.
13. **PROPOSED · How faint “faint” is.** The row at rest is .45 opacity. The system has no opacity tokens; `--gw-text-3` and `--gw-text-4` are colours, not states.
14. **PROPOSED · The confirmation time.** “Copied” stays for **2 seconds**, as in group 5. The system has no timing rule for confirmations.

## Behaviour to confirm

15. **PROPOSED · Regenerate only on the latest reply.** An older reply is changed by Edit (on the message before it) or by Branch.
16. **PROPOSED · Versions are kept, never deleted.** Each version of a person's message keeps the replies that followed it, and a new message continues from the version on screen. The Engine needs to keep every version and know which one is current.
17. **PROPOSED · Branch carries the messages up to the reply and the files Mira wrote in them.** It carries the version on screen only, and not the reactions. The new Conversation is named “<original> · branch”. Both Conversations mark where they part.
18. **PROPOSED · Reactions are a fixed set of six, one per person per message.** Mira reads them as feedback the next time it reads the Conversation. A reaction does not start a Turn.
19. **PROPOSED · An Agent may react instead of writing** when a short sign is enough, for example a thank-you. Its reaction carries its face.
20. **PROPOSED · A retry is set for the usage reset when every account has run out.** The Engine already names the reset time (`resetsAt`, #642). The retry sends the same message once, at that time. Cancel drops it and leaves the product's line and “Try again”. Until then a new message is held in the box. If the usage has still not come back at the reset, the retry is set again for the next reset.
21. **PROPOSED · In a Team chat a Viewer has Copy and nothing else** under every message. The product already replaces the box with the view-only line.


---

# Proposals: round 5, group 1

Nothing below was added to `tokens.css`. Each item is drawn in `1-box-draft-attachments.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · The attachment tile** (`.att`). It is 196 × 52 (188 × 56 on a phone), with `--gw-r-md`.
   - It holds a 40px square (the kind's mark on `--gw-bg-tertiary`, or the picture), the name at 13px, one 12px line in `--gw-text-3`, and a 24px ×.
   - **A file** is outlined: a `--gw-border-1` hairline. **A reference** (a link, a linked Conversation) is filled: `--gw-bg-tertiary`, as in group 2's chips.
   - **Open** (its preview showing): `--gw-bg-active` with a 1px `--gw-border-1` ring.
   - **Could not preview:** the line reads “Could not preview”, with the lock or alert mark, in `--gw-text-2`.
   - It replaces the product's 96 × 64 thumbnail in the box, so every kind lines up. The thumbnail stays for the sent message.
2. **PROPOSED · The row of tiles** (`.att-row`): above the words in the box. It wraps on a desktop and scrolls sideways in one row on a phone.
3. **PROPOSED · The restored lines** (`.composer__ctx`, group 3's line inside the box):
   - “Restored your unsent message” with the `restore` mark and Undo;
   - “N attachments could not be restored: … Attach them again.” with the alert mark and Attach a file;
   - “Draft cleared” with a tick, for five seconds.
4. **PROPOSED · The preview in place** (`.pv`): the pane surface with a hairline ring and `--gw-r-lg`, in the strip over the box. It has a head (tile, name, line, ×), a body of at most 288px (220 on a phone) that scrolls inside, and a foot with the kind's own action and “Remove from the message”. Each kind has a body:
   - a document's first lines (`.pv-doc`);
   - a PDF's first page at 1 : 1.414 on `--gw-bg-subtle` (`.pv-page`);
   - a spreadsheet's first rows (`.pv-table`);
   - an image at its own proportions (`.pv-img`);
   - a link's address in the code style (`.pv-link`);
   - pasted words (`.pv-paste`);
   - a linked Conversation (`.pv-conv`);
   - “Could not preview” (`.pv-none`).
5. **PROPOSED · “Add a link” in the + menu** (`.menu.linkf`): a 320px form in the menu's place, with a 36px field on `--gw-bg-subtle`, one line under it (`--gw-danger-text` when the words are not a link), then Cancel and Add.
6. **PROPOSED · The drop layer** (`.drop`): a dashed layer over the box, `1.5px dashed --gw-text-3` on `--gw-bg-pane`, at least 104px tall and growing upward. It holds a 40px round mark, the words at 14px semibold and one line at 12px. It says “Drop files to attach” or “Drop to link this Conversation”.
7. **PROPOSED · “Link in the message”** in a Conversation row's ⋯ menu, and the row being dragged (faded to .5 with a dashed outline).
8. **PROPOSED · The limits under “Attach a file”** (“Up to 5 files, 20 MB each”), as the row's second line.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

9. **PROPOSED · Icons to add to `components/shell-icon.tsx`:**
   - `doc`: a page with three lines;
   - `pdf`: a page with a picture of a page;
   - `paste`: a clipboard with lines, for pasted content and Put it back as text;
   - `restore`: a clock with a turning arrow, for the restored draft;
   - `drop`: an arrow down into a tray, for dropping files.
10. Already in the product: `clip`, `image`, `alert`, `slash` and `at`. From the earlier groups: `link`, `globe`, `lock`, `table`, `video`, `external` (group 5) and `help` (group 2).

## Token questions

11. **PROPOSED · A dashed line.** The drop layer uses `--gw-text-3` as a 1.5px dashed border, because the hairline tokens are too faint to dash. The system has no dashed-line token.
12. **PROPOSED · The tile's size.** 196 × 52 fits three tiles in the 620px column. The system has no sizes for file parts beyond the product's thumbnail (96 × 64) and chip (28px).
13. **PROPOSED · Drawn pictures.** Without photos, an image is drawn in greys (`--gw-bg-active`, `--gw-bg-tertiary`, `--gw-text-3`, `--gw-text-4`). A real product would show the file itself.

## Behaviour to confirm

14. **PROPOSED · Attachments beyond images.** The product attaches PNG, JPEG, GIF and WebP only, because the Engine reads only images in a Run (#155). Documents, PDFs, spreadsheets, video and other files need a way to Mira: for example, saved into its work folder, where it can read them. Until then the box would keep refusing them with the product's “The agent can’t read that kind of file yet.”
15. **PROPOSED · 5 files of 20 MB, against the Engine's 10 MB a Run.** `lib/attachments.mjs` keeps `maxRequestBytes` at 10,000,000 for one Run, images included, and refuses a larger send with “These images and text are too large to send together.” Five files of 20 MB would not fit one Run, so files would need to go another way (see 14). The size line drawn here gives only the per-file limit.
16. **PROPOSED · Drafts kept per Conversation, on the device.** Words, links and linked Conversations always come back. A file comes back only if the device still holds it, and the line names each one that did not. Undo is offered until the draft is changed.
17. **PROPOSED · A long paste becomes an attachment** above 20 lines or 1,200 characters. It counts as a file and can be put back as text.
18. **PROPOSED · A link in the box loads nothing.** Mira reads the page when the message is sent, and the preview shows the address only, as group 5's consent rule asks.
19. **PROPOSED · Linking a Conversation.** Dropping a Conversation from the list, or “Link in the message” on its row, lets Mira read that Conversation when the message is sent. Nothing in it changes. Only the person's own Conversations are in their list, so nothing private to someone else is shared. The open Conversation cannot be linked into itself.
20. **PROPOSED · Links and Conversations do not count toward the 5 files.**
21. **PROPOSED · Every kind previews in place, the image too.** The product opens a chosen image in a dialog (`PreviewDialog`). Here it opens over the box like every other kind, so a person can look and keep typing.
22. **PROPOSED · “Could not preview” shows on the tile as soon as it is attached**, not only when the preview is opened.


---

# Proposals: round 6, group 7

Nothing below was added to `tokens.css`. Each item is drawn in `7-conversations-list.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · The Agent's face on every Conversation row** (`.thread-item__team`, 18px), as the product's team-chat rows already have. It lets the Agent filter be seen.
2. **PROPOSED · Unread on private Conversations,** with the product's team-chat mark: the title in semibold and `.sb-unread--dot` (8px, `--gw-accent`) at the row's end.
3. **PROPOSED · Status words in the row's end** (`.thread-item__end`): “Running” in `--gw-text-2`, breathing like the activity line; “Waiting on you” in `--gw-wait-text`; the time otherwise. On a phone they sit on a second line in the 44px row.
4. **PROPOSED · Pinned:** a “Pinned” section on top of the list, labelled with the pin mark, in every order.
5. **PROPOSED · The list's head** (`.lhead`):
   - “Conversations”, the unread count pill (`.lcount`: `--gw-bg-tertiary`, a 6px accent dot and the number, 20px high), and “Mark all as read” as a link button;
   - under them, **Filter** and the order button (`.ltool`: a 28px pill with a 1px `--gw-border-2` ring, 36px in a 44px band on a phone); Filter carries the number of filters on, in a 16px `--gw-primary` badge;
   - when filters are on, removable chips (`.lchip`, 26px, `--gw-bg-tertiary`), “2 of 11 shown” and Clear filters.
6. **PROPOSED · The filter panel** (`.lpop--filter`): 296px on the menu surface, with Status, Agent and Show. It uses the product's check box (`.sel-box`) and its Current/Archived switch (`.cv-seg`, with Both added). Each choice shows its count; the foot keeps the live count.
7. **PROPOSED · The order menu** (`.lpop--sort`): Updated, Created, Tokens used, each with one line, a tick on the one in use, and the note that pinned stays on top.
8. **PROPOSED · List menus become sheets on a phone** (`.lpop`): the row's ⋯ menu (with the Conversation's name at its top), the order menu, the filter panel and the prompt list all rise from the bottom over a scrim, with a grab bar.
9. **PROPOSED · The empty result** (`.lempty`): a `--gw-bg-subtle` card with the filter mark, a line that names what was looked for, and one way out per filter with what it would show, then Clear filters.
10. **PROPOSED · Archived rows in the list:** the archive mark with the date, the title in `--gw-text-2`, and the product's Restore in place of ⋯.
11. **PROPOSED · The unread mark on the phone's menu button** (`.mtop__dot`): an 8px accent dot with a 2px ring in the head's colour.
12. **PROPOSED · The timeline rail** (`.rail`): one mark per prompt the person sent, on the transcript's end side; 10 × 2px in `--gw-text-4`, the prompt in view 22 × 3px in `--gw-text-1`; 36 × 20 buttons. Its card (`.rail__card`, 248px on the menu surface) gives the time, “3 of 8” and the first two lines.
13. **PROPOSED · The ring where a jump lands:** 2px `--gw-text-2` around the prompt's bubble, fading over 1.2s.
14. **PROPOSED · The kept prompt** (`.kept`): a 36px pill on `--gw-bg-pane` with a hairline ring and `--gw-shadow-pill`, under the head at the user's side of the column: the up mark, “You · 10:42” and the prompt's first line.
15. **PROPOSED · Scroll to bottom** (`.tobot`): a 36px round button on the pane surface centred above the box, growing into a pill, “3 new messages”, when messages arrive below.
16. **PROPOSED · The prompt sheet on a phone** (`.plist`): “Your prompts” in the head opens a list of 56px rows with the number in a 24px circle (filled for the prompt in view), the first line and the time.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

17. **PROPOSED · Icons to add to `components/shell-icon.tsx`:**
   - `pin` and `unpin` (the pin with a slash);
   - `filter`: a funnel;
   - `sort`: an arrow down beside three shortening lines;
   - `unread`: the chat bubble with a dot at its corner, for Mark as unread;
   - `markRead`: the chat bubble with a tick, for Mark as read and its toast;
   - `readAll`: a double tick, for the “3 marked as read” toast;
   - `arrowDown`: for Scroll to bottom (the product's `arrow` points to the start side, for right-to-left);
   - `prompts`: a line with three marks beside it, for “Your prompts” on a phone.
18. Already in the product: `restore`, `archive`, `calendar`, `history`, `check`, `dots`, `up`, `chevronDown`, `x`, `link`.

## Token questions

19. **PROPOSED · The rail's marks.** 10 × 2 and 22 × 3 with a 20px step. The system has no sizes for a scroll rail.
20. **PROPOSED · The count's dot at 6px.** The product's unread dot is 8px; inside a 20px pill it is drawn at 6px, as the activity line's dot is.
21. **PROPOSED · Status text colour.** “Waiting on you” in a row uses `--gw-wait-text`, as the product's corner pill does for waiting. Running stays grey, so the accent stays the unread colour only.

## Behaviour to confirm

22. **PROPOSED · Unread for private Conversations.** A Conversation is unread when an Agent replies, asks or finishes while the person is elsewhere; opening it reads it; the open one is never unread. The product reads the same for team chats today (#1028).
23. **PROPOSED · The count counts Conversations, not messages,** and leaves out archived ones.
24. **PROPOSED · Mark all as read clears every unread Conversation,** including those a filter hides, and says how many, with Undo.
25. **PROPOSED · Pin.** Pinned stays on top in every order and follows the filters. Archiving unpins. Pins are the person's own.
26. **PROPOSED · Status from the Engine.** Running, Waiting on you and Idle need the Engine to say, per Conversation, whether a Turn is running or stopped on a question or a Permission request. The Inbox's “waiting on you” count may be the same source.
27. **PROPOSED · Tokens per Conversation.** Sorting by tokens used needs the Engine's token count per session. Only the person's own Conversations are listed, so the counts are theirs.
28. **PROPOSED · Filters and order are kept for the session,** while the person moves between Conversations, and reset when they leave the Company.
29. **PROPOSED · Show: Current, Archived, Both.** The product's switch on All conversations, with Both added, replaces an “Include archived” switch.
30. **PROPOSED · The rail shows from four prompts,** marks only the person's prompts, and is a sheet on a phone.
31. **PROPOSED · The kept prompt** shows only while its prompt is out of view and its answer still on screen.
32. **PROPOSED · New messages never move the thread** while the person reads above them; Scroll to bottom counts them (from 240px away from the end).

# Proposals: round 7, group 4

Nothing below was added to `tokens.css`. Each item is drawn in `4-voice.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## New components

1. **PROPOSED · The dictation shortcut,** Ctrl+Shift+Space (⌘+Shift+Space on a Mac). It starts and stops the product's dictation from anywhere in the Conversation, and the words still go in at the box's cursor.
2. **PROPOSED · The mic's tip** (`.mtip`): 264px on the menu surface over the mic. It shows the product's “Voice dictation” and “Hold and talk, or click once to start”, then the keys and “starts and stops it · Esc cancels”. It is tied to the mic by `aria-describedby`.
3. **PROPOSED · Keys** (`.kbd`): 22px high, at least 24px wide, on `--gw-bg-tertiary` with a hairline ring, in `--gw-fs-xs`. They are used in the tip and in Your voice.
4. **PROPOSED · The shortcut's line** in the product's waveform: “Listening · English · Ctrl+Shift+Space to finish”. The live voice button steps aside while dictation runs, so the line fits.
5. **PROPOSED · The countdown near the limit:** with 10 seconds left, the clock and dot in `--gw-wait-text` and the line “8s left · stops at 1:00”.
6. **PROPOSED · The line after a stop at the limit,** at the top of the box: “Stopped at 1:00, your longest recording. What you said is in the box.”, with Change.
7. **PROPOSED · On a phone, dictation's line above the row,** “Listening · English · tap Stop when you’re done”, with 20 of the 28 bars in the row.
8. **PROPOSED · Read aloud** in group 6's row under a reply, after Copy. While reading, it is “Stop” on `--gw-bg-active`, the reply has a 1px `--gw-border-1` ring, and the sender line says “Reading aloud”.
9. **PROPOSED · The speaking bars** (`.sbars`): three 2px bars, 10px high (14px in the bar above the box), in the text's colour. They move over 900ms only while something is said, and stand still under reduced motion.
10. **PROPOSED · The Reading aloud bar** (`.vbar`): 44px above the box, on the pane surface with a hairline ring and `--gw-r-lg`. It holds the bars, “Reading aloud”, whose reply it is, Go to it and Stop.
11. **PROPOSED · Read replies aloud:** a switch item in the box's + menu (`menuitemcheckbox` with the product's switch). While it is on, the line “Replies are read aloud as they land”, with Turn off, sits at the top of the box.
12. **PROPOSED · Your voice:** a page of its own in Settings, beside Your account, reached from the person's menu (“Your voice · Dictation, live voice and the wake word”). It is built only from Settings' parts:
    - Dictation: the shortcut and Longest recording;
    - Live voice conversations: End of your turn, Thinking sound with Listen, and Wake word.
13. **PROPOSED · The live voice switch on Settings → Voice:** a new group, Live voice conversations, at the end of the product's page.
    - The switch reads “Members talk with Agents out loud and hear them answer. Billed by the minute on the Company’s own OpenAI key.”
    - When on, a row names the engine, “OpenAI Realtime”, and says its minutes show in Usage.
    - With no provider, the switch is quiet, with “Needs a speech-to-text provider and an OpenAI key in Providers first.”
    - A Manager sees On or Off.
14. **PROPOSED · Talk with Mira:** a waveform button in the box, beside the mic, in the mic's quiet style.
15. **PROPOSED · The live voice panel** (`.lv`).
    - **On a desktop** it takes the box's place, on the box's own surface, radius and shadow. It holds the face at 40px, the name, the state in words, the clock, the words as they are said, and three buttons: Mute (pressed when muted), End (`--gw-danger-text` with a 1px `--gw-border-1` ring) and the primary “Stop listening and send”.
    - **On a phone** it is a full screen: the face at 112px, the words centred, a 48px “Stop listening and send”, and Mute and End as 56px round buttons with their words under them.
16. **PROPOSED · The line over a finished voice conversation** (`.vdiv`): hairlines either side of the waveform mark and “Voice conversation · 3:42”, in `--gw-fs-xs`, `--gw-text-3`.
17. **PROPOSED · The ear button and its pill** (`.ear-btn`, `.ear-pill`).
    - The button is a 36px circle-btn at the end of the head, pressed on `--gw-bg-active` with a `--gw-border-1` ring.
    - The pill beside it is 32px on the pane surface with the pill shadow: “Listening for “Hey Mira”” with a grey breathing dot, “Paused while you dictate”, “Paused while this tab is hidden”, “Listening again for “Hey Mira””, “Heard “Hey Mira””.
    - On a phone the pill sits under the head, centred.
18. **PROPOSED · The quiet line when voice is not set up** (`.composer-note`), under the box in `--gw-text-2`: “Voice isn’t set up yet. An Administrator sets this up.” An Administrator gets “Set it up in Settings”. When live voice alone is off: “Live voice is off for Saltmarsh Studio.” It replaces today's red error, as nothing went wrong.
19. **PROPOSED · “Your voice” in the person's menu,** under Settings.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

20. **PROPOSED · Icons to add to `components/shell-icon.tsx`:**
    - `speaker`: a speaker with two waves, for Read aloud;
    - `live`: five upright strokes of a waveform, for Talk with Mira, Your voice and the line over a voice conversation;
    - `micOff`: the mic with a slash, for Unmute;
    - `ear` and `earOff` (the ear with a slash), for the wake word;
    - `note`: a musical note, for the thinking sound.
21. Already in the product: `mic`, `stop`, `play`, `pause`, `x`, `send`, `check`, `clock`, `gear`, `team`, `user`, `at`, `slash`, `clip`, and Settings' `building`, `bot`, `layers`, `key`, `gauge`, `info`, `book`, `bulb`, `repeat`, `plug`, `cpu`.

## Token questions

22. **PROPOSED · Settings' spacing as tokens.** The overlay uses its own `--s1`… `--s16` (settings.css). They are not in `tokens.css`, so this file writes their pixel values. They could join the tokens, or stay local to Settings.
23. **PROPOSED · A face state for speaking.** The face has listening and thinking; speaking uses working here.
24. **PROPOSED · The face at 112px** on the phone's live voice screen: larger than any size the product draws today.
25. **PROPOSED · The amber of the last 10 seconds** uses `--gw-wait-text`, the product's colour for “waiting”. A “time running out” colour of its own may be wanted.

## Behaviour to confirm

26. **PROPOSED · The shortcut, Ctrl/⌘+Shift+Space:** to be checked against the browsers and systems the product supports, and against input-method switching.
27. **PROPOSED · The longest recording is a person's choice:** 30 seconds, 1, 2 or 5 minutes, default 1 minute (today's fixed limit). Longer recordings cost more on the Company's speech-to-text provider; an Administrator may want a ceiling.
28. **PROPOSED · At the limit, keep what was said** and write it, as a Stop does, with a line that says why.
29. **PROPOSED · Read aloud uses each Agent's own voice** from its Settings, through the Engine's speech provider (the one Listen uses). It does not depend on the speech-to-text provider.
30. **PROPOSED · One reading at a time.** Dictation and live voice stop it; typing and sending do not.
31. **PROPOSED · Read replies aloud is the person's own,** across Conversations. It reads only replies that land after it is turned on; a newer reply takes over.
32. **PROPOSED · Your voice is saved per person, in gtmworks** (it is about people, ADR 0033), and applies in every Company the person belongs to.
33. **PROPOSED · End of your turn:** the pause after which a live voice conversation sends what was said by itself (0.5s, 1s, 1.5s, 2.5s; default 1s). “Stop listening and send” sends at once.
34. **PROPOSED · The thinking sound plays on the person's device,** not from the Engine. None, Soft tick, Low hum; default Soft tick.
35. **PROPOSED · Live voice runs on the Engine** with the Company's own OpenAI key, through OpenAI Realtime. The Engine would need to support it. It is off by default, an Administrator's switch, and billed by the minute on the Company's key. Its minutes show in Usage.
36. **PROPOSED · A live voice conversation belongs to the Conversation it starts in.** Each exchange is written into the thread as ordinary messages under one line with its length. An interrupted answer is kept with “…”. A conversation with nothing said adds nothing.
37. **PROPOSED · The wake word listens on the device only,** in the open tab and for the word alone, and sends nothing until it hears it. It pauses while the person dictates, while live voice runs, and while the tab is hidden. The word is “Hey” and the Agent's name.
38. **PROPOSED · The wake word needs live voice on** for the Company and the person's own Wake word switch. Without both, there is no ear button.
39. **PROPOSED · Turning live voice off** lets open conversations finish and starts no new one.
40. **PROPOSED · No voice engine:** the mic and the live button stay, quiet and reachable, with a line that says who sets it up, before anything is recorded.


# Proposals: round 8, group 9

Nothing below was added to `tokens.css`. Each item is drawn in `9-projects-floating-box.html` from existing tokens only, and is listed here so Omar can accept it into the system or turn it down.

## The name

1. **PROPOSED · “Project” for a person's own group of Conversations around a folder.** GLOSSARY.md lists “project” (مشروع) under _Avoid_ for a Business line. This group uses the word only because the brief does, and only in this sense: a person's own group of Conversations around one folder of one Agent's work folder. It is never a part of the Company's business. If the two could be confused, other words for it are “folder” or “workspace”, though GLOSSARY.md avoids “workspace” too, for the Company. The Arabic word is still to be chosen, and it should not be «مشروع».
2. **PROPOSED · “Session” only for the other app's file.** Once imported, it is a Conversation, as GLOSSARY.md asks.

## New components

3. **PROPOSED · The Projects section** in the sidebar, between the Agents and the Conversations, with a + at its end (a 28px `ibtn`). It holds the projects, their Conversations under them on a 0.5px `--gw-border-2` hairline, and “Hidden · N” with Show and Fold.
4. **PROPOSED · A project's row:** group 7's row with the colour mark, the name, the number of Conversations in `--gw-fs-xs` `--gw-text-3`, and a 14px arrow (right when folded, down when open). The ⋯ takes the number's place on hover and focus. The active project's name is semibold, and a hidden one's is `--gw-text-2`.
5. **PROPOSED · The project's mark** (`.prj-mark`): a 16px square with `--gw-r-xs` corners, a diagonal gradient from a look colour's first to third stop, and a 0.5px `--gw-border-2` inner ring. It is 20px in the delete confirm and 12px on the phone's head.
6. **PROPOSED · The project's ⋯ menu:** New Conversation in this project, Rename, Colour, The idea, Hide or Show in the list, and Delete project. Desktop: next to its button. Phone: a sheet with the project at its top (group 7's sheets).
7. **PROPOSED · The colour swatches:** eight 24px squares in the menu, each a `menuitemradio` with its colour's name. The chosen one has a 2px `--gw-bg-pane` gap, a 1.5px `--gw-text-1` ring and a white tick. On a phone they are 36px in a 44px band.
8. **PROPOSED · Rename in place:** the row on `--gw-bg-active` with a 28px field on the pane surface with a `--gw-border-1` ring, and the line “Enter to save · Esc to cancel”. Leaving the field saves.
9. **PROPOSED · The delete confirm** (group 6's dialog, as an alert dialog): “The files stay in Lead’s work folder, in lead/brand-voice. Its 2 Conversations move back to your list.”
10. **PROPOSED · The short line with Undo:** the product's short line at the top, with a strong `link-btn` Undo, for 8 seconds.
11. **PROPOSED · The + menu beside Projects:** Open a folder as a project; Import a session.
12. **PROPOSED · The folder picker**, group 6's dialog at 560px:
    - a pill row of Agents with their faces;
    - a breadcrumb of the work folder;
    - a radio list of folders, 48px rows on `--gw-bg-subtle`. The chosen one is on `--gw-bg-active` with a 1px `--gw-border-1` ring and a tick;
    - a line saying what the project will be called and where its Agent works.
13. **PROPOSED · The project in the head:**
    - on a desktop, the mark and the name in `--gw-text-2`, then “/”, before the Conversation's title in the head pill. At the end of the head, a 32px pill with the folder mark and the path in monospace, then the bulb for the idea;
    - on a phone, a second line in the head: the mark, the name and the path.
14. **PROPOSED · A new Conversation's start in a project:** the face at 48px, “New Conversation in Tidewater launch”, where the Agent works, and that it reads the idea first (or “Write the idea”). The box's placeholder is “Ask Mira about Tidewater launch”.
15. **PROPOSED · The idea panel:** 480px beside the thread on `--gw-bg-chrome`, with `--gw-r-lg` and the modal shadow, over the scrim. On a phone it fills the screen. It holds:
    - a head (“The idea IDEA.md”, the project, who reads it);
    - the text field;
    - a foot with the saved state and Generate again.

    Empty, it shows “No idea yet” with Generate idea and Write it yourself. While writing, the text comes in with a caret, with a line saying what the Agent reads and Stop. “Replace this idea?” is asked inside the panel, on `--gw-bg-subtle`.
16. **PROPOSED · The import dialog:**
    - who continues it and in which project, as the product's `set-input` selects;
    - a dashed drop area (1px `--gw-border-1`, solid on `--gw-bg-active` while a file is over it);
    - the file row with a 96×4px bar while it reads;
    - the refusal in `--gw-danger-text` with “Choose another file”.
17. **PROPOSED · The line over an imported session:** hairlines either side of the import mark and “Imported from Hermes Desktop · 8 messages”, with the file's name under it in `--gw-text-3`.
18. **PROPOSED · The box's grip:** a 32×4px bar in `--gw-border-1` (40px wide and `--gw-text-3` on hover) in a 48×24px button over the box's top edge. It shows on hover and focus. Its tip is 288px on the menu surface.
19. **PROPOSED · The floating box:**
    - 480px wide, with the modal shadow, placed by the person anywhere inside the Conversation;
    - a 36px bar at its top with the grip, its state in words, and Dock;
    - while dragged, 1.5% larger with a 1px `--gw-border-1` ring.
20. **PROPOSED · The dock target:** while the box is dragged, its place is a dashed `--gw-border-1` outline of the box's height and radius, “Drop here to dock”. Near it, the outline turns solid on `--gw-bg-active`, “Release to dock”.

## New icons (same family: 24px box, 1.75 stroke, round caps and joins)

21. **PROPOSED · Icons to add to `components/shell-icon.tsx`:**
    - `grip`: six dots, for moving the floating box;
    - `dock`: a window with a bar at its foot, for Dock;
    - `eyeOff`: the product's `eye` with a slash, for Hide and Hidden.
22. Already in the product: `folder`, `trash`, `pencil`, `eye`, `spark`, `download`, `bulb`, `restore`, `alert`, `file`, `compose`, `plus`, `check`, `x`, `dots`.

## Token questions

23. **PROPOSED · Project colours as tokens.** The marks use the eight look colours of `lib/agent-look.ts`, as the faces do. They are values in code, not tokens. If projects stay, the eight could become tokens shared by faces and projects.
24. **PROPOSED · A monospace token.** Paths and file names use the same `ui-monospace` stack the earlier groups use for code. There is no font token for it.
25. **PROPOSED · A “lifted” shadow.** The dragged box uses `--gw-shadow-modal` plus a 1px ring. A shadow of its own for something held in the hand may be wanted.

## Behaviour to confirm

26. **PROPOSED · A project is one folder of one Agent's work folder,** and its Conversations are with that Agent. To discuss: whether a project can span Agents, or whether a person can bring a second Agent into a project's Conversation.
27. **PROPOSED · Projects are a person's own,** saved in gtmworks (they are about people, ADR 0033), and never shared or shown to others. The folder and its files are the Agent's, in the Engine.
28. **PROPOSED · A folder can be one project per person.** The picker shows a folder that is already a project and won't choose it again.
29. **PROPOSED · Deleting a project deletes nothing else:** the folder and its files stay, and its Conversations go back to the list. Undo for 8 seconds.
30. **PROPOSED · Hiding a project** only takes it out of the list; its Conversations stay under it.
31. **PROPOSED · IDEA.md is a file in the project's folder,** read by the Agent first in each Conversation of the project. Generate idea asks the Agent to draft it from the folder and the project's Conversations. Saving writes the file. Generate again asks before replacing. Needs the Engine to read the file first.
32. **PROPOSED · Importing a session:** the Engine turns another app's export (.json or .jsonl, up to 20 MB) into a Conversation, keeping the order, roles and times of its messages, with a line naming where it came from. Which apps' formats are read is the Engine's to say; the working screen reads a messages list with roles. Anything else is “not a session”.
33. **PROPOSED · The floating box** is a person's choice on a desktop: it stays where they leave it, in every Conversation, until they dock it. Whether that place should be kept from one visit to the next is still to decide. At phone width it is always docked, with no grip.
