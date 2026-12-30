# Notes: round 1, group 3

`3-steer-queue-shelf.html`: the strip above the box while the Agent works. It has two parts: a working Conversation screen, then a gallery of 26 states, each drawn at 1440 and at 390. English, dark.

## Sources

- **The product repo was cloned.** `git clone --depth 1 https://github.com/growthmora/gtmworks reference/repo` worked, at commit `c978a8e`. Where the repo and the older project copy differ, I followed the repo, as the brief says.
- `reference/repo/DESIGN.md`: the system, its tokens and rules (Neutral Canvas, Flat by Default, Logical Axis, the motion tokens, 44px targets).
- `reference/repo/app/tokens.css`: every value. `tokens.css` here is that file trimmed to the 69 properties this group uses, with the values unchanged.
- `reference/repo/app/shell.css`: the Conversation's own styles, ported for the sidebar, the head pill, the transcript, the bubbles, the Steps, the live activity line, the box and the menus.
- `reference/repo/app/face.css`, `components/agent-face.tsx`, `lib/agent-look.ts`, `lib/agent-looks-client.tsx`: the orb faces, drawn with the same markup, layers, outlines and look numbers. They match `design-reference-orb/`.
- `reference/repo/components/shell-icon.tsx`: the line-icon set (24px box, 1.75 stroke).
- Approved prototype `d893e749…/app.js`: the sidebar's Conversations list (All conversations, then Today, Yesterday and Earlier, rows with a time and a ⋯ menu).

## Decisions

### Layout of the strip
- The strip sits in the chat's 620px column, directly above the box. From top to bottom it holds **Mira's work** (the shelf), then the **queue**, then the **box**. The queue is next to the box because it holds the person's own words, and it is what they reach for while typing.
- The shelf and the queue are two separate surfaces. Both use the pane fill, a hairline ring and the 16px radius (`--gw-r-lg`). Neither has a shadow, following the Flat-by-Default rule.
- Each shelf row has two lines: what it is, then its state. Pressing the row opens its detail in place. Variable text, such as goal titles and task names, is cut to one line and shown in full one press away. State words are never cut.

### Steer
- Steer shows only while a Turn runs **and** the box has words. It is a secondary pill next to Send, so Send stays the one solid button.
- While a Turn runs, **Send queues** the message and **Steer sends it into this Turn**. Enter queues; Ctrl or Cmd + Enter steers. I put Stop as a quiet circle just before Steer, so it stays in reach while typing. With an empty box, the button is Stop, as in the product today.
- A steer waits, faded and marked "Steering · lands after this step", until the current Step ends. It then lands in the thread as the person's own bubble at that place: after the Steps already done, and before the Steps and words that answer it. A small "Steer" line tells it apart from a queued message.
- If Stop is pressed before a steer lands, the steer moves to the front of the queue so it is not lost.
- Steer is not offered while a reply is paused for its continuation, or while the Turn waits on background tasks. There is no next Step for a steer to land after.

### Queue
- Collapsed, the queue is one line: "N queued" and the next message. Expanded, each message has its own numbered row, in sending order.
- Pressing a row's text opens the whole message in place. This is the row's preview.
- On a desktop, a row shows Edit and Delete when the pointer or keyboard is on it. The ⋯ menu holds everything: Steer with this, Send next, Edit, Delete. On a phone there is only the 44px ⋯ menu.
- **Send next** puts a message first in line, marked "Next". If nothing is running, for example when the queue is paused after Stop, it sends that one message at once and the rest stay paused. Each menu choice says what it will do under its name.
- **Edit** moves the message back into the box. The box says "Editing queued message" with Cancel, and Send becomes Save. The row stays in its place, faded, marked "Editing".
- **Delete** has no confirmation. The row's place shows "Queued message deleted" with Undo for six seconds.
- **Stop** stops the reply ("Stopped by you") and pauses the queue, so the next message does not start on its own after the person has just said stop. **Resume** sends the next message, then the rest in turn.
- **Held:** while a reply is paused to be continued, a new message is held, not started in the gap. The panel reads "1 held · Sends when Mira finishes this reply", and the row is marked "Held".

### Shelf: Mira's work
- The head line reads "Mira's work" next to the Agent's face, with **Hide** at the end. Hidden, the shelf becomes one small "Show Mira's work" button. The queue is never hidden.
- **Background processes:** each shows a plain name first and the raw command one press away. Running shows the time so far and Stop. Stop goes through "Stopping…" to "Stopped by you". Ended rows read "Finished · exit code 0" or "Failed · exit code 1" (word, mark and colour), with Dismiss. Opening a failed row shows its output.
- **Goal bar:** the first words of the goal; the Turn count and criteria met ("Turn 4 of 20 · 1 of 3 criteria met"); a state tag (Active, Waiting, Paused, Blocked, Done). Opened, it shows the full goal, the waiting condition or the blocking reason in words, the criteria under "Done when", and the actions: Pause, Resume, Try again and Clear.
  - **Blocked** uses the orange of "waiting on you" (`--gw-wait-*`), because it needs a person.
  - **Clear** asks once, in place, not in a dialog: "Clear this goal? Mira stops working toward it. What it made so far stays."
  - Stopping a Turn also pauses an active goal, so it does not start again by itself.
- **To-do list:** collapsed, it shows the to-do Mira is on now ("Now: Draft the Instagram posts"), "3 of 7 done" and a thin bar. Opened, it lists every to-do as done, now or next, each with its own mark.
- **"Will resume when 2 background tasks finish"** leads the shelf when the reply has ended but the Turn will continue by itself. The two tasks are listed right under it.

### List
- **"Tasks completed"** replaces a Conversation row's time once its Agent has finished its whole to-do list while the person was elsewhere. It stays until that Conversation is opened. On a desktop it hides under the pointer, as the time does, to make room for ⋯. On a phone the row's ⋯ moves into the row's own space so the words stay visible. A screen reader hears the row's name followed by "tasks completed".

### Roles
- A private Conversation belongs to one person, and these parts act on that person's own Turns, so they are the same for every Role that can write: Administrator, Manager and Contributor. I drew them once, as a Manager. The Team chat, where a Viewer can only read, is not part of this group.

### Colour, type, motion, access
- Greys carry everything. The only hues are the Agents' faces, the teal working dot (`--gw-accent`, as in the product), the orange of "waiting on you" and red for a failure or Delete. Every state also has a word or a mark, so colour is never the only signal.
- Type is the reference's face, IBM Plex Sans Arabic, as `--gw-font` names it, in the system's sizes (12, 13, 14, 15). The product loads it through its framework, so it is not in the repo. I embedded its Latin cut in the two weights the product loads, 400 and 600, from the font's open-licence Google Fonts files. `--font-plex-arabic` is set on the page as the framework would set it. The raw command and output use the system monospace stack, as the reference's `.menu__code` does.
- Motion uses only the system's tokens: 150ms for hover, 200ms for panels rising, 280ms for the progress bar, the ease-out curve in and the ease-in curve out, with the list staggered 40ms. In the working screen, a part already on screen does not rise again on the next press. Under reduced motion everything stops, as in the product. Gallery frames are still pictures.
- Focus is always visible (`--gw-focus`). Every icon-only button has a name. Expanding rows say whether they are open. The row menu works with the arrow keys, and Escape closes it. On a phone every control has a 44px press area. Small controls keep their drawn size inside an invisible band, the way the product's send button does.
- Layout uses logical properties, so right-to-left will work later. The one physical part is the progress bar's fill direction, which has its own `[dir="rtl"]` rule.

### How the file is built
- One self-contained file with no outside requests: the fonts are embedded, and the faces and icons are inline SVG and CSS. The design tokens are inlined from `tokens.css`.
- Narrow-screen rules use the frame's own width (`@container`) instead of the window's, so a 390 frame and a 1440 frame can sit on one page. In the product they are the same rules at 767px. The working screen uses the window's width, so a narrow window shows the phone layout.
- Desktop frames are drawn at 1440 and scaled down to fit the page. Phone frames are 390 at full size.

## Content
Everything is made up. The Company is Saltmarsh Studio, the brand is Tidewater Cold Brew, the person is Nour Haddad (Manager), and the Agents are Mira, Juno and Lead (the Main Agent). Links use `tidewater.example`. No real company, price, result or testimonial appears.

---

# Notes: round 2, group 5

`5-reading-a-reply.html`: the reply itself. It has a working Conversation screen, then a gallery of 41 states, each drawn at 1440 and at 390. English, dark. `3-steer-queue-shelf.html` was not changed.

## Sources

- The same clone as round 1, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- `reference/repo/app/shell.css`: the reply's own styles. Ported for the sender line, the bubbles and `.steps`/`.step` (Done, and Skipped with its hollow dot). Also ported: the Engine's cards `.reply-card`, `.qcard`, `.opt` and `.kv`, with `.card__actions`, `.card__outcome`, `.btn--primary` and `.btn--secondary`, plus `.badge` and `.tool-tile`.
- `reference/repo/app/permission-card.tsx` and `lib/messages/en.json`: the words of the permission card are the product's:
  - the choices: “Allow once”, “Always allow”, “Don’t allow”;
  - the outcomes: “Allowed once”, “Always allowed”, “Not allowed”, and “Closed with no answer”;
  - the “Command” row.
  The question card's “Answered” is the product's too.
- `reference/repo/app/conversation-thread.tsx`: today the product draws a reply as plain text with its links. Markdown in a reply is therefore new here, and it is listed in PROPOSALS.md.
- Group 3's file: the shell, sidebar, head, box, icons, faces and small controls (`.link-btn`, `.ibtn`, `.sbtn`, `.tag`, `.code`). They are the same code, so the two files read as one product.
- `tokens.css` now holds every token groups 3 and 5 use: 71, values unchanged. Group 5 added two, both existing tokens: `--gw-r-card` and `--gw-shadow-card`, for the question and permission cards.

## Decisions

### Where each part sits in a Turn
- Under the sender line, from top to bottom: what the Agent did in the order it happened, then the reply's words, then the cards the Turn left. The cards are the sub-agent, the artifact, “files changed”, previews and embeds. Last come the Engine's cards: a question or a Permission request. This follows the product's rule that Steps sit between the sender line and the bubble, and the Engine's cards follow the words.
- A Turn that goes on after a question or a Permission request adds its new words and Steps below the card. The card stays where it was asked.

- **The order it happened (#5523).** A line of thinking, the calls it led to, the next line of thinking, the next calls. It reads the same live, for a reader who opens the Conversation in the middle of the Turn, and in the stored reply, in a private Conversation and in a Team chat. This replaces the first rule here, all the thinking and then all the Steps, which hid what each thought led to.
  - Calls with no thinking between them are one group with one line (“Used 3 tools”). A new group starts only where thinking came between. A question's call is its card and is no Step, live and stored, so it parts no group.
  - One group alone says how long the Turn took, as before. Several each say their own time, from the group's first call to its last answer, and none when that is under half a second.
- **A long Turn stays short (#5523).** A piece of thinking with the calls it led to is a stretch. A Turn shows its newest three stretches, and from five on the earlier ones stand behind one line at the top, “Used 7 tools earlier”, which opens to all of them in their order. So a Turn of 120 model calls at rest is as tall as one of ten. A stretch in which the person opened or closed something does not go behind the line: it stays where they left it.

### Thinking
- While it streams, it reads “Thinking”, and the newest three lines roll in faint under it. The live line under the reply also says “Thinking…”.
- When it ends, it folds to “Thought for 12s”. Under two seconds it reads **“Thought briefly”**, since “1s” tells the reader nothing. Pressed, it opens in full in the quiet grey of `--gw-text-3`, along the same thin line the Steps use, so it never reads as the reply.
- The time is how long the thinking took. In the working screen it is measured, so it shows the real seconds of the demo (about 4).

### Steps
- Each Step is the product's line: a dot, the Engine's plain label, and its state in words.
  - **Running** has a teal breathing dot.
  - **Done** has a tick.
  - **Skipped** has the product's hollow dot.
  - **Failed** has a red ring and the red word “Failed”.
  - **Stopped**, when the person stops the Turn, is drawn like Skipped.
  The label stays in the usual ink in every state; only the state word carries red.
- A Step with no label shows the tool's name (`image_crop`) as code, so it does not pass for a label. gtmworks never writes a label of its own.
- The whole line is a button. Opened, a Step shows in order:
  1. what it did, in one plain sentence;
  2. the fields that matter for its kind: query and links for a search, path and output for a read, command and output for a command, path and code for a write, link and error for a failed page;
  3. “Arguments and raw answer”, one more press away;
  4. the tool's name and how long it took, last and smallest.
  A Step with nothing but a raw call (no label) shows its arguments and raw answer directly.
- Every field has **Copy**, which turns to “Copied” with a tick for two seconds. If the browser blocks copying, it says “Not copied” rather than claiming success.
- The newest group stands open while the Agent works, on its newest five Steps, with “Show 12 earlier” above them when there are more. It folds when newer thinking and calls come after it, and when the reply lands (#5523). A group the person opened or closed, or opened a Step in, stays as they left it, after the reply lands too. Folded, the reference's line reads **“7 steps · 38 sec”**. The plan said “Used 5 tools”; the brief's word is Step, so the line counts Steps.

### Markdown
- Headings use the system's 17 and 15 sizes; body text stays at 15 inside the agent bubble. A Markdown bubble is 560px wide, the bubble's own limit.
- Tables, code blocks and terminal output sit in a quiet frame on `--gw-bg-sidebar`, each with a small name (Table, Link, Terminal) and Copy. A table copies as tab-separated rows, which a spreadsheet takes as rows. A wide table or terminal line scrolls sideways inside its frame; the page never does.
- **Terminal colour** uses meanings the system already has: teal (`--gw-accent`) for done or above plan, orange (`--gw-wait-text`) for a warning, red (`--gw-danger-text`) for an error, and grey for the prompt. Every coloured run also has a word or mark. A full terminal palette is a token question in PROPOSALS.md.
- A **file link** (report.md) is a button in the text. It opens the file's preview in place, under the reply, with Show all and ×.

### The cards a Turn leaves
- One frame for all of them: the pane fill, a hairline ring and the 16px radius, as group 3's shelf has, with a 32px icon tile, a title and one small line. The Engine's own cards (question, permission) keep the product's larger 24px card.
- **Sub-agent:** Juno's face, “Juno · Sub-agent for Mira”, the task in a full sentence, and the relayed stream. The stream shows the last three lines, with the newest in full ink and a caret; “Show all N lines” opens the rest. Done, it keeps the result in one line and “Done · 21 sec”, and “What Juno did” stays one press away. If the Engine's sub-agent has no Agent of its own, the card would show Mira's face and name the task instead. That is a product question, listed in PROPOSALS.md.
- **“3 files changed”:** folded, it shows how many are new or edited and the lines added and removed. Opened, it lists each file with New or Edited and its own counts. The + and − signs carry the meaning, so no colour is needed.
- **Artifact:** while it is written, “Generating… N lines” counts real lines over a quiet placeholder, never a guessed percentage. Done, the line becomes the file's name and size, with a **v2** badge (an earlier v1 is higher in the Conversation) and **Open**. In this file, Open draws the plan inside the card.
- **Preview of a page:** a page Mira made in its work folder, drawn small in the thread. It comes from Mira's own files, so it needs no consent.

### Embeds and consent
- Anything from another site (a diagram, a video, a link card) shows nothing from that site until the person presses **Load**. Before that, the card says where it comes from (“This video comes from video.example. Nothing loads from there until you choose to.”) and keeps the content's shape, so nothing jumps when it loads. “Open link” is always there as the other way.
- Before consent, a link card shows only the address, since its title and picture come from the other site.
- After consent: the diagram is drawn as an ordered funnel, the video as its poster with Play and its length, and the link card with its title, one line and its site.
- **This file loads nothing from outside**, so the video is a drawn poster. In the working screen, Play acts out the playback (the bar moves over 32 seconds). There are no photos: the poster and the link card's picture are plain shapes.

### The fold
- A long message shows its first eight lines, fading, with **Expand message**. Expanded, it shows the whole message with **Collapse message**. The fold is about length only: the whole message is there.
- **A compacted message** is one quiet pill-shaped line in its place: “A message here was compacted to save room. It can no longer be shown.” The wording is plain, not “context compressed”.

### A question of several parts
- One card, “Mira has 3 questions”, with a line on how to answer. Each part has its number, its question, the product's lettered rows and its own **Skip**.
- An answered part's number turns into a tick. A skipped part folds to “Skipped · Mira will pick”, with “Answer it” to bring it back.
- The foot has three thin bars and the count (“2 of 3 answered”, or “2 of 3 answered · 1 skipped”), then **Confirm and continue**. It stays off until every part is answered or skipped, and the count beside it says why.
- Answered, each part keeps only its answer, and a skipped one says what Mira picked. The card ends with the product's “Answered · 10:55”. If the Turn is stopped first, it reads “Closed with no answer”.

### Permission request
- The product's card: a tile, the Engine's description as the title, “Mira stopped to ask before doing this”, the command as written, then the choices.
- The four choices are in the brief's order: **Allow once** (the one solid button), **For the rest of this Conversation**, **Always allow** and **Don’t allow**. They sit two to a row on a desktop, because “For the rest of this Conversation” does not fit four across, and one to a row on a phone.
- Answered, the card keeps its title and command, faded as the product does, and says what was chosen and when (“Allowed for the rest of this Conversation · 10:56”). Mira carries on below it.

### Roles
- Only the Permission request depends on the Role:
  - **Contributor:** three choices, with one line saying “Always allow is for Managers and Administrators.” Drawn for Salma Fawzy, a Contributor.
  - **Manager:** all four choices.
  - **Administrator:** sees what a Manager sees, as the brief and the product's code say (“Always allow” for an Owner and a Manager only). Not drawn separately.
- Everything else in a reply reads the same for every Role that has a private Conversation.
- **Viewer:** has no private Conversation, so no Viewer frame is drawn.

### Colour, type, motion, access
- Greys carry everything. The hues are the faces, teal for working or done, orange for waiting on you, and red for failed or an error. Each one comes with a word or mark.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in group 3. Code, paths and terminal output use the system monospace stack, as group 3 does.
- Motion uses only the system's tokens: 150ms for hover and press, 200ms for parts rising in, and 280ms for the Engine's cards. Steps rise in turn. Under reduced motion everything stops. Gallery frames are still pictures.
- In the working screen, the screen is redrawn without replacing what did not change. Faces keep breathing, the scroll keeps its place and the box keeps its caret.
- Every control can be reached by keyboard and shows `--gw-focus`. Openers say whether they are open, and status changes are spoken.
- On a phone every control has a 44px press area: Copy and the card buttons keep their drawn size inside an invisible band. The file link inside a sentence is a text link and keeps its line height.
- Layout uses logical properties, so right-to-left will work later. The funnel's arrows and the video bar have their own `[dir="rtl"]` rules.

## Content
Everything is made up: Saltmarsh Studio, Tidewater Cold Brew, Nour Haddad (Manager), Salma Fawzy (Contributor), the Agents Mira and Juno, the launch-week numbers, and every `*.example` address. No real company, price, result or testimonial appears.

---

# Notes: round 3, group 2

`2-commands-skills-search.html`: “/”, “@”, help and search. It has a working Conversation screen, then a gallery of 28 states, each drawn at 1440 and at 390. English, dark. `3-steer-queue-shelf.html` and `5-reading-a-reply.html` were not changed: their checksums are the same before and after the build.

## Sources

- The same clone as rounds 1 and 2, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- `app/conversation-composer.tsx` and `lib/composer-mentions.mjs`: the product's own “@” and “/” list.
  - A token starts at the start of the message or after a space, so the “@” inside an email address opens nothing.
  - Arrow keys move and wrap; Enter or Tab picks; the list is one `listbox` with section labels.
  - A row has an icon, its words and its code in `.menu__hint .menu__code`.
  - All of this is kept as it is.
- `lib/composer-mentions.mjs`: today the product has one Command, `/agent` (“Make a new agent”, `plusCommandAgent`), and only an Administrator gets it (decision 0074). Everyone else has no Commands. The words “Make a new agent” are the product's.
- `app/shell.css`: `.menu`, `.menu__label`, `.menu__hint`, `.menu__code`, the selected row, `.composer .menu`, and the “+” turning into a cross when its menu is open. All are ported.
- `components/shell-icon.tsx`: `slash`, `at`, `image`, `folder`, `plug`, `clip`, `gear`, `eye`, `spark`, `bolt`, `book`, `userPlus`, `open` and `alert` are the product's own. The build reads them from the file, so they cannot drift.
- `lib/messages/en.json`: “Search is not available yet” (`searchIsNotAvailableYet`). The one search box is new.
- Groups 3 and 5: the shell, sidebar, head, box, faces, icons and small controls (`.sbtn`, `.ibtn`, `.link-btn`, `.code`), as the same code. `tokens.css` now holds every token groups 3, 5 and 2 use: 71, values unchanged. Group 2 added none.

## Decisions

### “/”: Commands, Skills and Agents
- One list, three groups, in that order. With nothing typed after “/”, a **Most used** group comes first: `/goal`, the Launch report Skill and Juno. The rest follow in their groups, without repeating those three.
- Typing narrows on the start of the code (`/co` keeps `/compact`, `/content-calendar` and `/competitor-scan`), as the product does. The typed letters are semibold and underlined, so a match never depends on colour. Most used goes away once a letter is typed.
- **Commands only run from the start of the message.** A “/” later in the words offers only Skills and Agents.
- Picking a **command** writes it into the words (`/goal `), as the product does today. Picking a **Skill** or an **Agent** takes the typed “/…” out and leaves a chip.
- **Arguments:** after `/goal `, `/title `, `/model ` or `/agent `, the list becomes what can follow:
  - a line with the code and what to write (“until… what done looks like”);
  - suggestions from this Conversation;
  - for `/model`, the models the Company allows, with a tick on the one in use.

  Picking one fills it in. Send runs the command.
- A command that runs does not land as the person's message. One quiet centred line in the thread says what it did (“/goal · Goal set: until the week-2 plan is approved”).
- **No matches** says so in one line and gives the way on: “Send it as it is, or clear it. In an empty box, ? shows what you can use.” Sending “/brunch” sends the words; nothing runs.
- The list is 400px wide, against the “+” menu's 288px, so a row holds its name, one line and its code.

### “/” moves the Agents
- In the product, “@” calls an Agent and “/” holds the Commands. The brief puts Agents under “/” and keeps “@” for files, folders, links, images and tools, so this file does the same.
- Picking an Agent leaves its chip with its face. That Agent answers the message, here in the open Conversation. This is a product change, written in PROPOSALS.md as behaviour to confirm.

### Roles
The command set is made up but plausible. The only real one is `/agent`, for Administrators only.

| Command | Contributor | Manager | Administrator |
|---|---|---|---|
| `/goal`, `/compact`, `/title`, `/new` | yes | yes | yes |
| `/model` | no | yes | yes |
| `/agent` | no | no | yes |

- A command the Role does not allow is **absent** from the list, not greyed out.
- Typed in full anyway, the list stays closed, and a line inside the box says who can run it: “Only Administrators can make a new agent.” or “Only Managers and Administrators can change the model.” Send is off, and the line is its description for a screen reader. “Remove /agent” takes the command out and keeps any words after it.
- The Roles in the gallery:
  - Salma Fawzy, Contributor;
  - Nour Haddad, Manager;
  - Karim Mansour, Administrator (a new made-up name for this round).

  Every frame names its Role.
- **Viewer:** has no private Conversation and no box, so there is no Viewer frame.
- In search, “Make a new agent”, “Invite a Member”, “Members and Roles” and “Plugins” show only for an Administrator.

### A command with an attachment
- An attachment (a file uploaded with the message) is an **outlined** chip with a paperclip. A reference (something that already exists) is a **filled** chip with its kind's mark. They are different things and look it.
- With a command at the start and a file attached, the box says “A command cannot be sent with an attachment.” on the same line used for the Role. Send is off, and “Remove the file” is one press.

### “?” quick help
- A “?” alone in an empty box opens **Quick help**, in the place where the lists open. It has three parts:
  - what “/”, “@” and “?” do;
  - the commands this person's Role can use, each one press from the box;
  - the keys: Ctrl K, Enter, Shift Enter, ↑ ↓, Tab and Esc, with “On a Mac, ⌘ takes the place of Ctrl”.
- It is also the last row of the “+” menu. The “+” menu now names “Commands, Skills and Agents” (/), “A file, folder, link or tool” (@) and “Quick help” (?), each with its key, so the keys are learnt from the menu.
- On a phone the keys are left out, and one line says the + button holds the same things.
- Esc or × closes it. The “?” stays in the box as a character, so a message can still start with one.

### “@” and references
- “@” offers **Files, Folders, Links, Images and Tools**, in that order: the two most recent of each, then everything matching once a letter is typed. A name matches from the start of any word in it.
- Each row says where the thing lives: Mira's work folder, the Company files, or this Conversation.
- The tip at the foot: “Mira reads what you add with @. Keep typing to narrow.”
- Chips sit **in a row above the words** in the box, in the order picked, and **above the bubble** in a sent message, so a Skill reads before the words it applies to. A textarea cannot hold chips inside the line. Chips inside the sentence would need a rich text field, written in PROPOSALS.md.
- × on a chip takes it out. So does Backspace at the very start of the words, one chip at a time.
- **The chip's card:**
  - On a desktop, it opens on hover and on keyboard focus, and stays open when pressed.
  - It says what the thing is and where it lives, and offers **View** and **Open**. In the box it also offers “Remove from the message”.
  - On a phone there is no hover, so pressing the chip opens the same in a sheet from the bottom.
  - A tool's card says what Mira may use it for, with no buttons. An Agent's has Open. A Skill's has View.
- **View** opens the thing in place:
  - a file shows its first lines;
  - a folder lists its files;
  - an image shows a drawn frame of its size, since the file has no photos;
  - a link shows its address and “Nothing loads from tidewater.example until you open it”, as group 5's embeds do.
- **Open** goes to the thing where it lives. This file has only the Conversation, so Open shows a short line saying where it would go.

### The one search box
- Ctrl K (⌘ K on a Mac), or the search button in the sidebar, opens one box over the screen, 640px wide on a desktop. On a phone it is a full sheet with Cancel. Esc, Cancel or a press outside closes it, and the focus goes back where it was.
- **Empty:** the three things opened last, each with its kind, and one line: “Search finds Conversations, views, actions and settings by their names.”
- **Results** come in four groups in a fixed order: Conversations, Views, Actions and Settings, up to four each. Every word typed must start a word of the name. The match is underlined and semibold. ↑ ↓ move, Enter opens, and the selected row shows the Enter key.
- **No result:** “Nothing matches ‘brunch menu’”, with what it searched (names, not inside messages) and two ways on:
  - “Ask Mira about ‘brunch menu’” closes search and puts the words in the box;
  - “Clear search”.
- Search looks at names only. Searching inside messages is a bigger question, written in PROPOSALS.md.

### What a plugin adds around the box
Every plugin part carries the product's `plug` mark and the plugin's name, so it never passes for gtmworks's own. The three plugins are made up:
- **Banner (Stockist Sync):** a note above the box, in the same pane-and-hairline frame as group 3's strip. It has a title, one line, “From Stockist Sync · plugin”, one action (“Ask Mira for a post”, which fills the box) and × to dismiss.
- **Attach row (Asset Shelf):** “Add from Asset Shelf”, under the product's own “Attach a file” in the “+” menu, with “From Asset Shelf · plugin” under it. A plugin's rows always sit below the product's.
- **Action pill (Tone Guard):** “Brand check”, an outlined pill beside the box's controls. Pressing it opens a small card naming Tone Guard, with its answer about the words in the box. In the drawn state it flags “cheap”, since the brief from group 5 avoids price talk.

### Colour, type, motion, access
- Greys carry everything. The only hues are the Agents' faces. Matches are marked by weight and underline, a blocked command by a lock and its words, and a plugin by its mark and name.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in groups 3 and 5. Codes (`/goal`) use the system monospace stack, as the product's `.menu__code` does.
- Motion uses only the system's tokens:
  - lists rise in at 120ms, as the product's menus do;
  - the search box and View rise in at 200ms over a 200ms scrim;
  - a phone sheet rises in at 280ms.

  Under reduced motion everything stops. Gallery frames are still pictures.
- **Keyboard:**
  - The box is a combobox, and the selected row is its active option.
  - Inside the search box, View and the phone sheet, Tab stays in the dialog.
  - The “+” menu moves with the arrow keys.
  - Esc closes whatever is open, innermost first.
  - Every icon-only control has a name.
- **On a phone:** rows are 44px, and chips, × and the pill keep their drawn size inside a 44px press area.
- Layout uses logical properties, so right-to-left will work later. Codes and paths keep left-to-right inside an isolated run.

### The demo control
- Above the working screen, a dashed box picks which Role the screen is drawn for: Salma (Contributor), Nour (Manager) or Karim (Administrator). It is part of the page, not the app, and says so.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- the people: Nour Haddad, Salma Fawzy and Karim Mansour;
- the Agents Mira, Juno and Lead;
- the Skills, the model names (Standard, Fast, Thorough) and the plugins (Stockist Sync, Asset Shelf, Tone Guard);
- the shops (Harbor Pantry, Fieldhouse Grocer, The Corner Larder);
- every `*.example` address.

No real company, price, result or testimonial appears.


---

# Notes: round 4, group 6

`6-acting-on-a-message.html`: the buttons under a message. It has a working Conversation screen, then a gallery of 27 states, each drawn at 1440 and at 390. English, dark. `2-commands-skills-search.html`, `3-steer-queue-shelf.html` and `5-reading-a-reply.html` were not changed: their checksums are the same before and after the build. `tokens.css` was not changed either. Group 6 uses 69 tokens, all of them already in it.

## Sources

- The same clone as rounds 1 to 3, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- `app/model-line.tsx` and `lib/messages/en.json`: the product's own words when every account an Agent can use has run out:
  - “Mira could not reply: every account it can use has run out of usage for now.” (`modelNoAccess`)
  - “The usage resets on … at ….” (`modelUsageResets`)
  - “… ran out of usage.” (`modelAccountsRanOut`)
  - “Try again” (`conversationTryAgain`, `conversationSendAgain`)

  The scheduled retry and its Cancel are new.
- `app/c/[slug]/team/[agent]/team-chat.tsx`, `app/shell.css` (`.ro-line`, `.note`, `.sender--user`) and `en.json`:
  - the view-only line under a Team chat, with its eye mark and the product's words (`viewOnly`);
  - each Member's name over their message;
  - “Team chat with Mira” (`teamChatWith`) and “Everyone who works with Mira reads this chat.” (`teamChatLine`).
- `components/shell-icon.tsx`: `eye`, `pencil` and `bulb` are the product's own. The build reads them from the file.
- `app/conversation-thread.tsx`: today the product has no buttons under a message. Everything in the row is new and listed in PROPOSALS.md.
- Groups 3, 5 and 2: the shell, sidebar, head, box, faces, icons, Steps, small controls, the note line, the confirmation line and the demo control. They are the same code, so the four files read as one product.

## Decisions

### The row under a message
- **Desktop:** every message has a row under it. It is faint at rest and comes to full strength under the pointer or the keyboard. The latest reply's row is always in full, so the actions are visible without hunting.
- **Phone:** only the latest reply shows its row, because a phone has no hover. Tapping any other message opens its row, and a second tap or Esc closes it. The rows that are not shown can still be reached with the keyboard: each one appears as soon as the focus is in it.
- **A message with more than one version** always shows its row, on a phone too, so the versions are never hidden.
- **What is in each row:**
  - Mira's reply: Copy, then “Copy full response” when the reply is in several parts, then Regenerate (latest reply only), React and ⋯.
  - Nour's own message: Copy and Edit, set to the end side under the bubble. There is no React: a reaction is for someone else's words.
- The buttons are 28px icons with a name, shown as a tooltip and read by a screen reader. “Copy full response” is written out, because an icon could not tell it apart from Copy. On a phone they are 36px inside a 44px press area.
- The row moves with the arrow keys, Home and End, as a toolbar.

### Copy and “Copy full response”
- **Copy** takes the words of the reply's last part, the answer, without the sender line or the time. It turns into “Copied” with a tick for two seconds.
- **Copy full response** is offered only when the Turn's words are split by Steps. It takes every part in order and confirms with “Full response copied”. The Steps' labels are left out, because they are Mira's work, not its words. A reply in one part has Copy alone.
- The working screen copies for real. If the browser blocks it, the button says **“Not copied”** in red with a cross, as group 5's Copy does, and the status line says to select the words by hand.

### Regenerate
- Only under the latest reply. Regenerating an older reply would leave the messages after it answering words that are gone. To go another way from an older reply, Branch or Edit is used.
- The new version streams in the same place. The row goes away while Mira writes, the line under the thread says “Writing…”, and Send becomes Stop.
- When it lands, the row comes back with **“‹ 2 of 2 ›”** at its start. The arrows go between versions. An arrow with nowhere to go is faded and cannot be pressed.
- Stopping keeps what was written so far as the new version. If nothing was written yet, the empty version is dropped.

### Editing a sent message
- Edit turns the bubble into an editor in its place, at the bubble's width, with Cancel and **“Rerun from this prompt”**.
  - One line under the words says what happens: “Mira answers again from here. The reply after it stays as version 1, one press away.”
  - “Rerun from this prompt” stays off until the words change.
  - Ctrl or ⌘ + Enter reruns, and Esc cancels.
- Rerunning makes the edited words version 2 of the message. Mira answers them as a new Turn, and the message shows **“‹ 2 of 2 ›”** straight away.
- Each version of a message keeps its own replies. Going back to version 1 brings back what followed it, and going forward brings back version 2 and its reply. A new message continues from the version on screen.

### Branch into a new Conversation
- **The ⋯ choice:** “Branch into a new Conversation”, with the line “Goes on from this reply, in a new Conversation”, under ⋯ on a reply. On a phone, ⋯ opens a sheet.
- **One short confirm before anything is made.** It says what the new Conversation starts with: “The 2 messages up to Mira's 10:42 reply” and “launch-emails.md, which Mira wrote”. Then it says “This Conversation stays as it is.” Branch is the one solid button. On a phone the confirm is a sheet with two 44px buttons.
- **The new Conversation:**
  - It opens at once, named after the original with “· branch” (“Launch-week emails · branch”), and can be renamed like any other.
  - It starts with the carried messages, then one line: “Branched from **Launch-week emails** · at Mira's 10:42 reply”, with “Open the original”.
  - It takes the top row of Today in the list, and a short note at the top says “Branched. This is the new Conversation”.
  - Only the version on screen is carried. Reactions are not carried, because they belong to the original.
- **The original:** the reply the branch came from gets one quiet line, “A branch was made from this reply”, with “Open the branch”. Nothing else in the original changes.

### Reactions
- **A small fixed set of six:** Good, Not right, Love it, Done, Looking and Idea.
  - Each is a line mark in the product's icon family, with its name under it in the picker and beside it on the chip. Neither a colour nor a glyph carries the meaning alone.
  - They are not emoji: the design system draws everything in one line family. Eye and bulb are the product's own; the thumbs and the heart are new.
- The picker opens over the row on a desktop. It moves with the arrow keys and closes with Esc. On a phone it is a sheet with 76px targets in three columns.
- **A reaction on a reply** is a 28px chip under it, with its mark and word. Each person has one reaction per message; picking another replaces it. Your own chip has a slightly stronger ring.
- **Removing it:** under the pointer or the keyboard, your chip's mark becomes a cross and “Press to remove” shows above it. The word stays, so it is clear which reaction goes. Picking the same reaction in the picker also removes it.
- **The Agent's own reaction:** a chip with Mira's small face, its mark and its word, which cannot be pressed. A screen reader hears “Mira reacted: Good”. An Agent reacts only where a short sign is enough, such as a thank-you. In the working screen, sending “Thanks, these work” gets Mira's “Good” and no words.
- Mira sees a reaction the next time it reads the Conversation. A reaction does not start a Turn.

### A retry at the usage reset
- When every account Mira can use has run out, the Conversation does not stop at an error. It sets a retry for the reset and says so in one line: “Mira ran out of usage · Retrying at 3:10, in 12m”, with **Cancel**. The line under it uses the product's words for the reset: “The usage resets on Fri, Dec 4 at 3:10. Mira sends your message again then, by itself.”
- The countdown is in minutes, then in seconds under a minute (“in 40s”). At the reset the line reads “Retrying now”, with the working dot, and the message goes again.
- **Cancel** drops the retry. What is left is the product's own red line, “Mira could not reply: every account it can use has run out of usage for now. The usage resets on … at ….”, with its “Try again”, and a quiet “You cancelled the retry.”
- Until the retry has gone, Send keeps a new message in the box and the status line says why.
- A screen reader hears the line when the retry is set, cancelled and started, not on every tick.
- **Times.** The brief writes “3:10”, so every time in this file is the short clock: 10:42, 2:58, 3:10. The product writes its clock in the reader's own locale (`clockOf` with a two-digit hour). Its format is the product's to keep, and it is not decided here.
- **Colour.** The clock mark is grey, not the orange of “waiting on you”, because nothing here waits on the person.

### Roles
- In a private Conversation these actions belong to its one person. They are the same for an Administrator, a Manager and a Contributor, so they are drawn once, for Nour Haddad, a Manager.
- **Viewer, in the Team chat:** drawn for Laila Samir, a new made-up name.
  - Every message, from Mira or from a person, offers **Copy only**: no Regenerate, Edit, Branch or reactions.
  - The box is replaced by the product's view-only line with the eye mark.
  - Each person's name is over their message, as the product's Team chat draws it.
  - A view-only account has no private Conversations, so the sidebar says that in their place.
- Writers in a Team chat (who can Edit their own message there, react, and so on) are not part of this group's list and are not drawn.

### Colour, type, motion, access
- Greys carry everything. The hues are only the faces, teal for the working dot, and red for “Not copied” and the product's failure line. Each one comes with a word or a mark.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in the earlier groups.
- Motion uses only the system's tokens:
  - 150ms for hover, press and the row coming to full strength;
  - 120ms for the picker and the menu rising;
  - 200ms for the editor, the retry line and the confirm;
  - 280ms for a phone sheet.

  The tick in “Copied” uses the system's spring. Under reduced motion everything stops. Gallery frames are still pictures.
- **Keyboard:** focus is always visible. The row is a toolbar, the picker and ⋯ move with the arrow keys, and Esc closes whatever is open, innermost first, and puts the focus back on the button that opened it. Inside the confirm and a sheet, Tab stays inside.
- **Logical properties throughout.** The version arrows and their order have their own `[dir="rtl"]` rule, so “‹ 2 of 2 ›” reads correctly right to left. The arrow keys follow the reading direction too.

### The demo control
- Above the working screen, a dashed box switches between Nour (Manager, private Conversation) and Laila (Viewer, Team chat). It also has a button that makes the next send hit the usage limit. It is part of the page, not the app, and says so.
- The retry's 12 minutes run at about a minute a second, so the whole countdown can be watched.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- the people: Nour Haddad, Salma Fawzy, Karim Mansour and Laila Samir;
- the Agents Mira, Juno and Lead;
- the shops and the emails;
- every `*.example` address.

No real company, price, result or testimonial appears.


---

# Notes: round 5, group 1

`1-box-draft-attachments.html`: the box. It has a working Conversation screen, then a gallery of 22 states, each drawn at 1440 and at 390. English, dark. The four earlier files were not changed: their checksums are the same before and after the build. These are `2-commands-skills-search.html`, `3-steer-queue-shelf.html`, `5-reading-a-reply.html` and `6-acting-on-a-message.html`. `tokens.css` was not changed either: group 1 uses 69 tokens, all of them already in it.

## Sources

- The same clone as rounds 1 to 4, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- `app/conversation-composer.tsx` and `lib/attachments.mjs`: what the product's box does with files today.
  - It attaches **images only**: PNG, JPEG, GIF and WebP (`imageTypes`). Any other kind is refused with “The agent can’t read that kind of file yet.” (`attachTypeRefused`).
  - The limits are **5 files a message** (`maxFiles`) and **20 MB a file** (`maxBytes`). This file keeps both.
  - A refused pick says why in one line in the box, in red (`.composer-error`).
  - A chosen image sits above the field as a thumbnail with its chip, and opens large in a dialog.
- `lib/messages/en.json`: the product's words, used as they are or as close as the new kinds allow:
  - “Attach a file” (`plusAttach`), “Remove {0}” (`attachRemove`), “Preview {0}” (`attachPreview`);
  - “This is the first part. The whole file is {0}.” (`agentFilePreviewMore`), under a document's preview;
  - “Each image can be up to 20 MB.” (`attachSizeRefused`), which becomes “Each file can be up to 20 MB.”;
  - “A message carries up to {0} images.” (`attachCountRefused`), which becomes “… up to 5 files.”;
  - “Undo” (`memoryUndo`, `boardUndo`).
- `app/shell.css`: `.composer-error`, `.file-chip`, `.file-thumb` and `.msg-files` are ported for the refusal line and the sent message.
- `components/shell-icon.tsx`: `clip`, `image`, `alert`, `slash` and `at` are the product's own. The build reads them from the file.
- Groups 3, 5, 2 and 6 provide the shell, sidebar, head, box, faces, icons, small controls, the + menu and its rows, group 2's chips, the toast and the demo control. They are the same code, so the five files read as one product.

## Decisions

### What is new to the product
- Today the box takes images only. **Documents, PDFs, spreadsheets, video and other files, links, pasted content, a pasted image, dropping files and linking a Conversation are all new.** They are drawn as the brief asks and listed in PROPOSALS.md as product changes, not as things the product does now.
- The Engine reads images in a Run, so the other kinds need a way in (#155 has the same note). That question is in PROPOSALS.md.

### The unsent message, kept
- The words and attachments in the box are kept for each Conversation separately, on this device, while the person is elsewhere.
- **Restored:** when the Conversation opens again, the box holds everything as it was. One quiet line inside the top of the box says “Restored your unsent message”, with **Undo**. It uses the same place and type as group 3's “Editing queued message”.
- **Undo** empties the box, words and attachments. “Draft cleared” stays for five seconds. Nothing was sent, so nothing else changes.
- The line goes as soon as the person types, adds or removes something, or sends. Undo is only offered while the draft is exactly as it came back.
- **What could not come back:** words, links and linked Conversations always come back. A file comes back only if the device still holds it: a browser can clear stored files, and a large file may not be kept. A second line names each file that did not come back: “2 attachments could not be restored: stockist-map.pdf and can-shot-02.png. Attach them again.” It is followed by **Attach a file**, the same picker as the + menu.
- Neither line has a colour of its own. The restore mark, the alert mark and the words carry them.

### Attachments in the box
- **Every kind is one tile**, 196 × 52 on a desktop:
  - the kind's mark, or the picture itself for an image, in a 40px square;
  - the name, cut to one line;
  - one quiet line with the kind and size (“PDF · 12 pages · 1.2 MB”), the site for a link, or the line count for pasted content;
  - × to remove it.
- The product draws a chosen image as a 96 × 64 thumbnail with its chip under it. Next to 52px tiles that would wrap unevenly, so in the box an image is a tile too, with its picture in the mark. The product's thumbnail stays where it already is: under a sent message.
- **Outlined or filled, as group 2 decided:** a file sent with the message is outlined. A link and a linked Conversation are references to something that already exists, so they are filled. A linked Conversation carries Mira's face.
- Tiles keep the order they were added. On a desktop they wrap, three to a row in the 620px column. On a phone they sit in **one row that scrolls sideways**, so the box never grows tall.
- Pressing a tile opens its preview. Its name for a screen reader is the product's “Preview {name}”, followed by the tile's line. × is the product's “Remove {name}”.
- **The + menu** holds the product's “Attach a file”, with the limits under it (“Up to 5 files, 20 MB each”), so they are known before picking. Under it is a new **“Add a link”**. Group 2's rows follow under a line.
- **Add a link** turns the menu into one field with Cancel and Add. “That doesn’t look like a link.” shows under the field if it is not one. Nothing loads from the link in the box: Mira reads the page when the message is sent.
- **What counts toward the 5:** files, pasted content and pasted images are uploaded, so they count. A link and a linked Conversation are references, so they do not.
- **Sent:** the attachments sit under the person's bubble, as the product draws sent images today. An image is a thumbnail with its chip, a file is a chip with the paperclip, and a link or Conversation is a filled chip.

### The preview of each
- A preview opens **in place, over the box**, in the strip where group 3's shelf sits. Only one is open at a time. It has a head (the mark, the name, the line, ×), the preview itself, and a foot with **Remove from the message**. It does not cover the thread; the thread gets shorter.
- The product opens a chosen image in a dialog. Here every kind opens the same way, so the image does too. That is a change, listed in PROPOSALS.md.
- What each shows:
  - **document:** its first lines, then the product's “This is the first part. The whole file is 3 pages.”;
  - **PDF:** its first page, drawn small at the page's proportions, with “Page 1 of 12”;
  - **spreadsheet:** its first rows as a table, with “The first 5 of 28 rows, from the first of 2 sheets.”;
  - **image:** in full at its own proportions, with its size in pixels and MB;
  - **link:** the address only, with “Nothing loads from tidewater.example until you open it.”, as group 5's embeds say, and Open link;
  - **pasted content:** the whole text, with **Put it back as text**;
  - **a linked Conversation:** its name, “Conversation with Mira · 6 messages · last at 10:45”, and what linking does.
- A wide sheet scrolls sideways inside the preview. A long one scrolls down inside it. The page never does either.
- The open tile is marked (`--gw-bg-active` and a stronger ring) and says it is open. Pressing it again, ×, or Esc closes the preview and puts the focus back on the tile.

### Could not preview
- A file that cannot be shown says **“Could not preview”** on its tile as soon as it is attached, so the person knows before sending.
- The drawn case is a PDF locked with a password, with the lock mark. The preview says why, that the file still goes with the message, that Mira cannot read a locked file, and what to do: attach a copy without the password. It never asks for the password in the Conversation.
- Any other file that cannot be read says the same with the alert mark.
- The tile is not red: the message is fine and can be sent as it is.

### Pasting
- **A large paste** (more than 20 lines or 1,200 characters) goes into the box as a **“Pasted content”** tile instead of into the words. The tile shows its first line and “Pasted content · 25 lines”. A shorter paste goes into the words as usual.
- **Put it back as text** moves it into the words, after any words already there, and takes the tile away.
- **An image pasted from the clipboard** has no name of its own, so its tile is named **“Pasted image”**, with the time it was pasted (“Pasted at 10:52 · 312 KB”). Sent, it is named “Pasted image 10:52”.

### Dragging onto the box
- **Files:** while files are dragged over the Conversation, a dashed layer covers the box: **“Drop files to attach”**, with “Up to 5 files, 20 MB each” under it.
  - The layer grows upward to at least 104px, so it is a big target even when the box is one line.
  - Dropping anywhere on the Conversation attaches. A file let go elsewhere on the page is ignored, so the window never opens it.
- **A Conversation from the list:** each row in the list can be dragged, except the open Conversation's own. Over the Conversation, the layer reads **“Drop to link this Conversation”** and names it. The dragged row is faded in the list.
- **Linked:** the Conversation becomes a filled tile with Mira's face, “Conversation · linked”. Its preview says Mira reads it when the message is sent, that nothing in it changes, and that it stays private to the person. Only a person's own private Conversations are in their list, so linking cannot share someone else's.
- **Without dragging:** the row's ⋯ menu has **“Link in the message”** (“Mira reads it when you send”). It is the keyboard way on a desktop and the only way on a touch phone. On the open Conversation's own row it is off, with “This is the Conversation you are in”.
- **The 390 frames:** a phone cannot drag, so the two drag states are drawn as a narrow desktop window and labelled so. In a narrow window the list is a sheet over the screen; it slides away as soon as a drag starts, so the box can be reached. The phone's own way is drawn as its own state (E4).
- The gallery draws what the pointer carries (“3 files”, “Launch-week emails”). In the working screen the browser draws its own.

### Refused
- **Over the size limit:** the file is not attached. One line in the product's red, under the words, says which file and gives the limit: **“brand-film.mov is 148 MB. Each file can be up to 20 MB.”** It is followed by **“Add a link to it instead”**, which opens the link field.
- **Over the count:** “A message carries up to 5 files. Not added: press-kit.pdf and stockist-map.pdf.”
- Files dropped together with a refused one are attached as usual. The line goes at the next change in the box. A screen reader hears it once (`role="alert"`, as in the product).

### Roles
- The box is the same for every Role that can write in a private Conversation: Administrator, Manager and Contributor. It is drawn once, for Nour Haddad, a Manager, and every frame says so.
- **Viewer:** has no box, as group 6 drew. No Viewer frame is drawn.

### Colour, type, motion, access
- Greys carry everything. The hues are the faces and the product's red for a refusal. The drawn pictures are plain shapes in the system's greys, because there are no photos.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in the earlier groups. An address uses the system monospace stack, left to right.
- Motion uses only the system's tokens:
  - 150ms for hover and press, and for the drop layer fading in;
  - 200ms for a tile, a preview and the lines rising in;
  - 120ms for the menus, as the product's do.

  Under reduced motion everything stops. Gallery frames are still pictures. In the working screen, a tile already on screen does not rise again.
- **Keyboard:**
  - the + menu and a row's ⋯ menu move with the arrow keys;
  - Esc closes the innermost thing open (a menu, then a preview, then the list on a phone) and puts the focus back where it came from;
  - removing a tile moves the focus to the next tile, or to the words;
  - Enter in the link field adds the link.

  Every control has a name, and status changes are spoken.
- **Phone:** tiles are 56px high, × keeps a 32px drawing inside a 44px press area, the link field and its buttons are 44px, and the preview's body is shorter (220px).
- Layout uses logical properties, so right-to-left will work later. Names are isolated with `<bdi>`, and addresses stay left to right.

### The demo control
- Above the working screen, two dashed boxes are part of the page, not the app, and say so:
  - **Leave and come back**, and **Come back with 2 attachments lost**: they reopen the Conversation with the draft restored. If the box is empty, they bring back a sample draft.
  - **Paste a long plan** and **Paste an image**: a stand-in for a clipboard that may not hold either.
  - **The sample files:** six files to drag onto the Conversation, or to press, which stands in for the system's file dialog. **All six at once** shows the size refusal.
- Real files and real pastes work too. Files from the person's own computer show their picture if they are images, and their first lines if they are plain text. Any other kind says “Could not preview”, because the page reads no format it cannot draw itself. This is a limit of the file, not a design decision.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- Nour Haddad and the Agents Mira, Juno and Lead;
- the files, their pages and sizes, and the week-1 numbers in the spreadsheet;
- the shops;
- every `*.example` address.

No real company, price, result or testimonial appears.


---

# Notes: round 6, group 7

`7-conversations-list.html`: the Conversations list, and moving inside a long Conversation. It has a working screen, then a gallery of 22 states, each drawn at 1440 and at 390. English, dark. The five earlier files were not changed: their checksums are the same before and after the build. These are `1-box-draft-attachments.html`, `2-commands-skills-search.html`, `3-steer-queue-shelf.html`, `5-reading-a-reply.html` and `6-acting-on-a-message.html`. `tokens.css` was not changed either: group 7 uses 69 tokens, all of them already in it.

## Sources

- The same clone as rounds 1 to 5, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- What the product's list has today:
  - **All conversations** (`app/all-conversations.css`, `lib/messages/en.json`): “Current” and “Archived”, search, Archive and Restore, a check box per row when selecting, and the empty lines “No conversations” and “No archived conversations”. The page shows each Conversation's Agent face.
  - **The sidebar's team-chat rows** (`app/team-chat-entries.tsx`, `app/shell.css`): an unread chat has its title in semibold and an 8px dot in `--gw-accent` (`.sb-unread--dot`), read as “New messages”. The dot says something arrived, not how many. Each row starts with its Agent's face at 18px (`.thread-item__team`).
  - **The product's toasts:** “Archived” and “Restored”. **The board's** “Clear filters”.
- What it does not have: pin, unread for private Conversations, “Mark all as read”, a status or Agent filter, an order, a rail of prompts, a kept prompt, or “Scroll to bottom”. All of these are drawn as new and listed in PROPOSALS.md.
- Ported as they are: `.thread-item__team`, `.thread-item.is-unread`, `.sb-unread--dot` (shell.css); the check box `.sel-box` and the Current/Archived switch `.cv-seg` (all-conversations.css). The face's state dots (`dot--working`, `dot--waiting`) come with `app/face.css`.
- `components/shell-icon.tsx`: `restore` (the product's Restore mark), `calendar` and `history` are the product's own; the build reads them from the file.
- Groups 3, 5, 2, 6 and 1 provide the shell, sidebar, head, box, faces, icons, small controls, menus, the toast, the row's ⋯ menu (with group 1's “Link in the message”) and the demo control. They are the same code, so the six files read as one product.

## Decisions

### What is new to the product
- The product's sidebar list has no pin, no unread for private Conversations, no filter and no order; its All conversations page has search and Current/Archived. **Everything in this group is new**, drawn from the product's own parts where it has one, and listed in PROPOSALS.md.

### The rows
- **Each row starts with its Agent's face** at 18px, as the product's team-chat rows and its All conversations page do. Without it, the Agent filter would have nothing to match on screen.
- **Unread** is the product's team-chat mark: the title in semibold and the 8px accent dot at the row's end, named “New messages” for a screen reader.
- **Status in words, not colour:** where the time is, a running row says “Running” (in `--gw-text-2`, breathing like the activity line) and a waiting row says “Waiting on you” (in `--gw-wait-text`). An idle row shows its time.
  - The plan had a teal dot for running. The product already uses the accent dot for unread, so a teal status dot would have said two things with one mark. Words carry the status instead.
- On hover or keyboard focus the ⋯ takes the end's place (as the product's rows do), so the end and the dot hide under it.
- **On a phone** a row that has words to say (Running, Waiting on you, a token count) carries them on a second line inside the same 44px row; plain times are left out, as the product does on a phone.

### Pinned
- Pin and Unpin are in the row's ⋯ menu. A pinned Conversation sits in **Pinned**, above Today, in every order and under every filter that lets it through.
- The change says “Pinned” or “Unpinned” in the short line at the top, with **Undo**.
- Archiving a pinned Conversation unpins it. An archived Conversation can't be pinned.

### Unread
- **Unread** means an Agent replied, asked or finished while the person was elsewhere. Opening the Conversation reads it. **The open Conversation never turns unread**: a reply there is read as it lands.
- **The count** counts Conversations, not messages, and never counts archived ones. It sits beside “Conversations” as a small pill with the same dot and the number (“● 3”). A screen reader hears “3 unread”.
  - The plan had “3 unread” in words. With “Mark all as read” on the same line, the words did not fit the 300px sidebar, so the dot stands for “unread”, as it does on every row.
- **Mark as unread / Mark as read** are in the row's ⋯ menu, with Undo. On the open Conversation's own row, “Mark as unread” is off, with “This is the Conversation you are in”.
- **Mark all as read** sits on the count's line, so the number it clears is beside it. Its name for a screen reader is “Mark all 3 as read”. It clears every unread Conversation, including those a filter hides; the line says how many (“3 marked as read”), with Undo. It shows only while something is unread.
- **A reply elsewhere:** the row moves to Today with the new time, turns unread, and the count goes up. Nothing pops up. On a phone, where the list is closed, the menu button carries a small accent dot and is named “Open the sidebar, 4 unread”.
- Read and waiting are separate: the dot says something arrived; “Waiting on you” says the Agent has stopped until the person answers. Marking a waiting Conversation read keeps “Waiting on you”.

### Filter
- **Filter** opens a panel under the button (a sheet on a phone):
  - **Status:** Running, Waiting on you, Idle;
  - **Agent:** Lead, Mira, Juno, each with its face;
  - **Show:** the product's Current and Archived, plus Both.
- Each choice shows how many Conversations it holds. Choices of one kind add up (Mira or Juno); kinds narrow each other (Mira, waiting on you).
- Every tick changes the list at once; there is no Apply. The panel's foot keeps the live count (“2 of 11 shown”), and on a phone “Show 2” closes the sheet.
- **Applied:** under the head, each filter is a chip with ×; then “2 of 11 shown” and **Clear filters** (the board's words). Filter carries the number of filters on.
- **Pinned rows follow the filters** like every other row.
- The plan had a switch, “Include archived”. The product already has Current and Archived as a switch on All conversations, so that is used, with Both added. It also gives the product's own “No archived conversations” a place.
- The count “of 11” is the Conversations in the chosen Show (11 current, 3 archived, 14 both).

### Order
- The order button shows the order in use and opens **Updated** (the default, last message first), **Created** (newest first) and **Tokens used** (most first), with a tick on the one in use.
- **By Created** the day sections use the day each Conversation was started, and rows show that time.
- **By Tokens used** the day sections give way to one ranked list, “By tokens used”, and each row shows its count (“48.2k tokens”) in place of the time and status. The Status filter still works.
- **Pinned stays on top in every order**, and the menu says so, so the order never looks broken.
- Only the person's own Conversations are in their list, so the token counts are theirs.

### Archived, and the empty result
- **Show: Both** adds the archived Conversations in their own section, “Archived”, at the end. Each has the archive mark and the date, its title in `--gw-text-2`, and, in place of ⋯, the product's **Restore** (“Restore {name}”). Restoring says the product's “Restored”, with Undo.
- **An empty result** names what it looked for: “No Conversation with Juno is waiting on you”. Under it, one button per filter, each saying what taking it off would show (“Remove “Juno” · 2 shown”), so no press leads to another empty list, and **Clear filters**. A filter whose removal still shows nothing is not offered.
- **Archived, when nothing is archived:** the product's own “No archived conversations”, and one line on how to archive.

### The long Conversation
- The sample is eight of Nour's prompts to Mira and one very long answer: the week-2 plan, day by day.
- **The rail:** a thin column of marks on the transcript's end side, one per prompt the person sent (not per message), vertically centred.
  - It shows once a Conversation has **four prompts or more**.
  - The prompt in view has a **longer, thicker, solid mark** (22 × 3px in `--gw-text-1`); the others are 10 × 2px in `--gw-text-4`. Size and fill carry it, never colour alone.
  - The prompt “in view” is the last one whose top has passed a line a third of the way down the transcript.
  - Each mark is a 36 × 20 button named “Prompt 3 of 8, 10:35: What did the stockist reel do…”. The arrow keys move between marks.
  - **On hover or keyboard focus** a card opens into the free space beside the rail, never over the column: the time with “3 of 8”, and the prompt's first line (two lines at most).
  - **Pressing a mark** scrolls the prompt to just under the head; its bubble rings for 1.2s where it lands. A screen reader hears the prompt.
  - The transcript keeps 56px on both sides while the rail shows, so the column stays centred and never runs under it.
- **On a phone** there is no rail: “Your prompts” in the head opens a sheet listing every prompt with its number, first line and time, with “you are here” on the one in view. Each row is 56px.
- **The kept prompt:** while the prompt in view has scrolled up out of sight and its answer is still on screen, it stays at the top as one compact line, at the user's side of the column: “You · 10:42 · Draft the week-2 plan day by day…”. Pressing it goes back up to the full prompt. The next prompt takes its place as it comes up. It is the pane surface with a hairline ring, like the head pill, so it reads as part of the head, not as a message.
- **Scroll to bottom:** once the person is more than 240px from the end, a round 36px arrow button sits centred above the box. It goes when they are back.
- **With new messages:** when the Agent adds messages below while the person reads further up, the button grows into a pill that counts them: “3 new messages”. The count is of messages, and only of those that arrived after they scrolled up. The thread never jumps while they read: new messages land below and wait. When the person is already at the end, new messages simply appear.

### Roles
- The list and the long Conversation work the same for every Role that has private Conversations: Administrator, Manager and Contributor. They are drawn once, for Nour Haddad, a Manager, and every frame says so.
- **Viewer:** has no private Conversations, as group 6 drew, so there is no Viewer frame.

### Colour, type, motion, access
- Greys carry everything. The hues are the faces, the product's accent for the unread dot, and `--gw-wait-text` for “Waiting on you”, always with words.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in the earlier groups.
- Motion uses only the system's tokens:
  - 150ms for hover and press, and the rail card;
  - 200ms for a row moving into place, the chips, the kept line and the scroll button rising in;
  - 120ms for the menus, as the product's do; 280ms for a phone sheet;
  - 1.2s for the ring where a jump lands, and the product's 1.4s breathing for “Running”.

  Under reduced motion everything stops and a jump is instant. Gallery frames are still pictures.
- **Keyboard:** menus, the filter panel, the prompt sheet and the rail move with the arrow keys; Esc closes the open menu or panel and puts the focus back on its button; every control has a name, and changes to the count and the list are spoken.
- **Phone:** the list's menus and panels are sheets; rows, menu rows, filter choices and the sheet's buttons are 44px or more; Filter and the order button keep a 36px drawing in a 44px band; the chips 32 in 44.
- Layout uses logical properties, so right-to-left will work later; the menus are placed from the start edge they open from. Titles are isolated with `<bdi>`.

### The demo control
- Above the working screen, a dashed box is part of the page, not the app, and says so:
  - **A reply lands in another Conversation:** the next read Conversation turns unread, moves to Today and the count goes up.
  - **Mira sends 3 more messages** into the long Conversation. Scrolled up, “3 new messages” counts them; at the end, they simply appear. If another Conversation is open, the long one turns unread instead.
  - **Scroll into the long answer** opens the long Conversation and scrolls into the week-2 plan, where the kept prompt shows.
- Opening any Conversation other than the long one shows a short sample.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- Nour Haddad and the Agents Mira, Juno and Lead;
- the Conversations, their times and token counts, the week-1 numbers, the shops and the plan.

No real company, price, result or testimonial appears.

# Notes: round 7, group 4

`4-voice.html`: voice. It has a working screen, then a gallery of 35 states, each drawn at 1440 and at 390. English, dark. The six earlier files were not changed: their checksums are the same before and after the build. These are `1-box-draft-attachments.html`, `2-commands-skills-search.html`, `3-steer-queue-shelf.html`, `5-reading-a-reply.html`, `6-acting-on-a-message.html` and `7-conversations-list.html`. `tokens.css` was not changed either: group 4 uses 68 tokens, all of them already in it.

## Sources

- The same clone as rounds 1 to 6, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- What the product's voice has today:
  - **Dictation in the box** (`app/composer-mic.tsx`, `app/shell.css` 468-477):
    - a hold of the mic records until it is let go; a click starts it and a second click finishes it; Esc and × cancel;
    - while it records, 28 bars take the field's place, with a breathing dot and a clock;
    - a recording stops by itself at 60 seconds (`LIMIT_S`);
    - the recording goes once to the Engine, and the words go in at the caret.
  - **The product's words** (`lib/messages/en.json`): “Listening ·”, “· release the button when you’re done”, “· click again when you’re done, or Esc to cancel”, “Writing what you said…”, “The microphone could not be opened. Allow it in the browser and try again.”, “An Administrator can choose one in Settings.” and “Hold and talk, or click once to start · Esc cancels”.
  - **Settings → Voice** (`app/settings-voice.tsx`): Hermes's speech-to-text options for the whole Company. The rows are Transcribe with, Model, Language, Vocabulary and Silence trim. Each change is saved at once. An Administrator changes them and a Manager reads them, with “Only an Administrator changes these.”. With no provider it says “No speech-to-text provider has a key yet.” and shows “Add a key in Providers”. The page is in the Engine group of Settings; a Contributor does not have it (`lib/settings-overlay.mjs`).
  - **Each Agent's own voice and speed, with Listen** (`app/settings-agent-voice.tsx`, `/api/agent-speak`).
  - **The face's listening and thinking states** (`app/face.css`) and the word “Listening” (`agentStatusListening`).
- What the product does not have, so all of it is drawn as new and listed in PROPOSALS.md:
  - a dictation shortcut;
  - Read aloud on a reply, and a switch to read every reply aloud;
  - a Member's own voice preferences;
  - a live voice conversation;
  - the wake word and its ear button;
  - a quiet line when no voice is set up;
  - the live voice switch.
- Ported as they are:
  - `.wave`, `.wave__bars`, `.wave__bar`, `.wave__hint`, `.composer__rec`, `.rec-dot` and `.composer-error` (shell.css);
  - `.me-menu__head` and the person's menu (`app/account-menu-view.tsx`);
  - the Settings overlay's bar, breadcrumb, section list and page, `.panel-card`, `.panel-row` and its parts, `.panel-empty`, `.set-input`, `.set-hint`, `.segmented--field` and `.switch` (settings.css, shell.css). The overlay's own spacing names (`--s1`… `--s16`) are not product tokens in `tokens.css`, so their pixel values are written out (4, 8, 12, 16, 20, 24, 32, 64).
- From the product's files, read by the build:
  - `components/shell-icon.tsx`: `at`, `slash`, `clip`, `gear`, `team`, `user`;
  - `app/settings-icons.tsx`: `building`, `bot`, `layers`, `key`, `gauge`, `info`, `book`, `bulb`, `repeat`, `plug`, `cpu`.
- From the earlier groups:
  - groups 3, 5, 2, 6, 1 and 7 give the shell, sidebar, head, box, faces, icons, small controls, menus, the short line at the top and the demo control;
  - group 6 gives the row under a reply (Copy, Regenerate, React, ⋯);
  - group 7 gives each row's Agent face and the phone's head.

  They are the same code, so the seven files read as one product.

## Decisions

### What is new to the product
- Dictation itself is the product's. **New here:** the shortcut and its line; the countdown near the limit; the line after a stop at the limit; Read aloud; the read-every-reply switch; Your voice; live voice; the ear; the quiet line when nothing is set up; and the live voice switch on Settings → Voice.

### Dictation by the shortcut
- **The shortcut is Ctrl+Shift+Space** (⌘+Shift+Space on a Mac). It starts and stops dictation from anywhere in the Conversation, not only from the box. The words still go where the cursor was in the box. Esc cancels, as today.
  - The plan named it as an assumption. Ctrl+Space alone often switches the input language, so Shift is added. Whether it clashes with a browser or system on the setups the product supports is to be confirmed (PROPOSALS.md).
- **The mic's tip** names it: the product's “Hold and talk, or click once to start” over the keys, then “starts and stops it · Esc cancels”. The tip is tied to the mic (`aria-describedby`), so a screen reader hears it too.
- **Started by the shortcut:** it is the product's recording (bars, dot, clock, × and Stop). The line reads “Listening · English · Ctrl+Shift+Space to finish”.
  - The product's line for a click (“click again when you’re done, or Esc to cancel”) and for a hold (“release the button when you’re done”) stay as they are.
  - The waveform button for live voice steps aside while dictation runs, so the line fits the 620px column without being cut.
- **On a phone** the row is too narrow for the line, so it moves above the row: “Listening · English · tap Stop when you’re done”. The row shows 20 bars of the 28.
- **Stopped:** the product's “Writing what you said…” sits in the box, which is read-only for that moment. Then the words go in at the cursor and the focus is back in the box. Dictation never sends on its own.
- **Near the limit:** with 10 seconds left, the clock and its dot turn amber (`--gw-wait-text`) and the line counts down, “8s left · stops at 1:00”. A screen reader hears “10 seconds left” once. The words carry it, not the colour.
- **Stopped at the limit:** what was said is kept and written, as if Stop had been pressed. A line at the top of the box says why, with Change, which opens Your voice: “Stopped at 1:00, your longest recording. What you said is in the box.”. The line goes when the person types or sends.
- **Blocked microphone:** the product's own red line under the box, as an alert.
- **Dictating stops any reading aloud**, so the microphone never hears the Agent's voice.

### Read aloud
- **Read aloud joins group 6's row**, right after Copy: a speaker mark named “Read aloud”.
- **It reads in the Agent's own voice**, the one its Settings set, which Listen already plays. In the working screen the browser's own voice stands in for it.
- **While it reads:**
  - the reply has a hairline ring and Mira's face is awake;
  - the sender line says “Reading aloud” beside three small moving bars;
  - the button becomes “Stop”.
- **The bar above the box,** “Reading aloud · Mira’s 10:42 reply”, Go to it, Stop, shows while anything is read, so it can be stopped from anywhere in the Conversation. On a phone it keeps Stop only.
- **One reading at a time:** Read aloud on another reply stops the first and starts the new one. Starting a live voice conversation or dictation stops it. Typing and sending do not.
- **Stop** ends it at once, with “Stopped reading aloud” in the short line at the top. The focus goes back to the reply's Read aloud. When the reading ends by itself it goes back the same way, without the line.
- **Read replies aloud** is a switch in the box's + menu, after the product's Call an agent, Commands and Attach a file. It is a menu item with a check (`menuitemcheckbox`) drawn as the product's switch. It is the person's own and follows them into every Conversation.
- **While it is on:**
  - a quiet line at the top of the box says “Replies are read aloud as they land”, with Turn off;
  - each new reply is read as it lands, never the old ones;
  - a newer reply takes over from one being read.
- Read aloud does not depend on dictation's provider, so it stays when no speech-to-text provider is set.

### A Member's own voice preferences
- **Opened from the person's menu** at the foot of the sidebar: under the product's Settings, a new item, “Your voice · Dictation, live voice and the wake word”.
- **It is a page of the product's Settings**, standing on its own beside Your account, so every Role with a box has it.
- **Its rows, saved as each is made (as Settings → Voice saves):**
  - **Dictation:**
    - the shortcut, shown as keys;
    - **Longest recording**: 30 seconds, 1 minute (today's limit, the default), 2 minutes, 5 minutes.
  - **Live voice conversations:**
    - **End of your turn**: Each Agent’s own, or 0.5s, 1s, 1.5s or 2.5s, as the product’s select;
    - **Thinking sound**: None, Soft tick or Low hum, with Listen, which turns into Stop while it plays;
    - **Wake word**: a switch. Off, there is no ear button.
- **Saved** shows in the short line at the top, over Settings, saying what was saved (“Saved: the thinking sound”).
- **Live voice off for the Company:** the live voice group says “Live voice is off for Saltmarsh Studio, so these wait until an Administrator turns it on.”
- **On a phone** Settings fills the screen, as in the product. Its section list steps aside, and rows with a choice put it under their words.

### A live voice conversation
- **Starting it:** a new waveform button in the box, “Talk with Mira”, beside the mic. It starts a live voice conversation in this Conversation. The wake word starts one too.
- **On a desktop it takes the box's place,** in the same 620px column and the box's own surface, so the thread stays readable above it. **On a phone it is a full screen**, with the face at 112px and the two round 56px buttons under a full-width “Stop listening and send”.
- **Its states:**
  - **Connecting…:** only End works.
  - **Listening:** the face's own listening state. The person's words appear as they talk, and “Stop listening and send” sends them at once. A pause as long as the person chose in Your voice sends them by itself. The working screen does both.
  - **Muted:** Mute becomes Unmute, pressed, with the mic slashed. The face rests, and the line says “Muted · Mira can’t hear you”. Muted, nothing reaches the Agent.
  - **Thinking:** the face's own thinking state, and “Thinking sound: soft tick” while the chosen sound plays. With None, nothing plays and the line is not shown.
  - **Speaking · talk to interrupt:** Mira's words appear as she says them. If the person talks, she stops and listens, and what she had said is kept with “…”. Speaking uses the face's working state; a speaking state of its own is a proposal.
- **The clock** counts the time talked, as that is what the Company is billed for.
- **End** closes it and the box comes back. Each exchange stays in the thread as an ordinary message, under one line: “Voice conversation · 3:42”. A conversation where nothing was said adds nothing.
- A spoken message is an ordinary message: it can be copied, read aloud, edited and branched.

### The wake word's ear button
- **Where:** at the end of the Conversation's head. On a phone it sits in the head before ⋯.
- **When it shows:** only when live voice is on for the Company and the person's wake word is on.
- **The word** is “Hey” and the Agent's name: “Hey Mira”.
- **Off:** an ear with a slash, “Listen for “Hey Mira””. **On:** the ear, filled, with a pill beside it: “Listening for “Hey Mira””, with a breathing grey dot. It is a toggle (`aria-pressed`); the slash and the words carry the state, not a colour. The dot is grey, not the accent, because the accent is the unread colour (round 6).
- **Paused while you dictate**, so the person's own words can't start a call. It listens again when dictation ends.
- **Paused while this tab is hidden.** When the person comes back it says “Listening again for “Hey Mira”” for 2.5s.
- **Heard “Hey Mira”**, with a tick. A moment later live voice opens, already listening, with “Heard “Hey Mira”” at the top of its words. The ear steps aside until End.
- On a phone the pill sits under the head, centred.

### No voice engine, and the Administrator's switch
- **No speech-to-text provider:**
  - the mic and the waveform button stay in place, dimmed (`aria-disabled`) but still reachable;
  - pressing either gives one quiet line under the box: “Voice isn’t set up yet. An Administrator sets this up.”;
  - an Administrator's line ends with “Set it up in Settings” instead, which opens Settings → Voice;
  - a Manager sees the Contributor's line, so they share a frame, labelled so.
  - The product today shows a red error after a recording is refused. A quiet line before any recording replaces it, as nothing went wrong.
- **Settings → Voice**, the product's page, gets a new group at its end, **Live voice conversations**, with one switch:
  - its words: “Members talk with Agents out loud and hear them answer. Billed by the minute on the Company’s own OpenAI key.” No price is shown: the cost is the provider's, on the Company's key;
  - off is the default;
  - when on, a row under it names the engine, “OpenAI Realtime”, and says where its minutes show: Usage;
  - with no provider set, the switch is quiet: “Needs a speech-to-text provider and an OpenAI key in Providers first.”
- **A Manager** reads the page as the product draws it for them, with the switch as “On” or “Off” and the product's “Only an Administrator changes these.”
- **A Contributor** has no Voice page in Settings, as in the product.
- **Live voice off, with dictation set up:** the waveform button is quiet, and pressing it says “Live voice is off for Saltmarsh Studio. An Administrator turns it on.” An Administrator gets “Turn it on in Settings” instead. The ear button is not shown.

### Roles
- Dictation, Read aloud, Your voice, live voice and the ear work the same for an Administrator, a Manager and a Contributor. Those frames are drawn for Nour Haddad, a Manager.
- **No voice engine:** one frame for a Contributor (the same for a Manager) and one for an Administrator.
- **Settings → Voice:** frames for an Administrator (nothing set up, off, on) and a Manager (read only).
- **Live voice off:** drawn for a Contributor.
- **Viewer:** has no box, so no voice. In the Team chat a Viewer keeps Copy only, as group 6 drew, so there is no Viewer frame.
- The people: Hana Youssef (Administrator), Nour Haddad (Manager), Salma Fawzy (Contributor).

### Colour, type, motion, access
- Greys carry everything. The only other colours:
  - the faces;
  - `--gw-wait-text` for the last 10 seconds of a recording;
  - `--gw-danger-text` for End and the blocked-microphone line.

  Each comes with words.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in the earlier groups.
- Motion uses only the system's tokens:
  - 150ms for hover, press and the mic's tip;
  - 200ms for the bars, pills and lines rising in;
  - 280ms for the phone's live voice sheet;
  - the product's 140ms for the waveform and its 1.4s breathing for the dot;
  - 900ms for the three small speaking bars.

  Under reduced motion the bars stand still at the product's own heights, and nothing else moves. Gallery frames are still pictures.
- **Keyboard:**
  - the shortcut and Esc work from anywhere in the Conversation;
  - menus move with the arrow keys;
  - Esc closes the open menu or Settings and puts the focus back on its button;
  - every control has a name, and every change of state is spoken (“Listening…”, “10 seconds left”, “Reading Mira’s 10:42 reply aloud”, “Heard “Hey Mira””).
- **Phone:**
  - the row's buttons are 36px in a 44px band;
  - the live voice buttons are 48 and 56px;
  - Settings' choices are 40 to 44px, and the switches have a 44px band;
  - the quiet line's link has a 44px band.
- Layout uses logical properties, so right-to-left will work later. The switch's knob and the breadcrumb's arrows turn round under `dir="rtl"`, and the waveform keeps its left-to-right order, as the product's does.

### The demo control
- Above the working screen, a dashed box is part of the page, not the app, and says so. Its controls:
  - **Administrator, Manager, Contributor:** whose screen it is.
  - **Voice set up:** take the speech-to-text provider away and back.
  - **Block the microphone:** the next start ends with the product's line.
  - **Skip to 8 seconds left:** while dictating.
  - **Say the next line:** what Nour says in a live voice conversation. While Mira speaks, it interrupts her.
  - **Say “Hey Mira”:** what the ear hears.
  - **Hide the tab for a moment:** the ear pauses, then listens again. Switching tabs does the same.
  - **Mira sends a reply:** to hear Read replies aloud.
- The preview cannot use a microphone or a live engine, so dictation writes a fixed sentence. Read aloud and Mira's live answers speak with the browser's own voice, when the browser has one. The thinking sound is made in the page.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- Nour Haddad, Hana Youssef, Salma Fawzy and the Agents Mira, Juno and Lead;
- the newsletter, the shops and what is said in the live voice conversation.

No real company's price, result or testimonial appears. OpenAI, whisper-1 and OpenAI Realtime are named only as the provider and engine a Company would choose. No price of theirs is shown.


# Notes: round 8, group 9

`9-projects-floating-box.html`: projects and the floating box. It has a working screen, then a gallery of 24 states, each drawn at 1440 and at 390. English, dark. The seven earlier files were not changed: their checksums are the same before and after the build. These are `1-box-draft-attachments.html`, `2-commands-skills-search.html`, `3-steer-queue-shelf.html`, `4-voice.html`, `5-reading-a-reply.html`, `6-acting-on-a-message.html` and `7-conversations-list.html`. `tokens.css` was not changed either: group 9 uses 69 tokens, all of them already in it.

## Sources

- The same clone as rounds 1 to 7, `reference/repo/` at `c978a8e`. Where the repo and the older project copy differ, the repo wins.
- What the product already has for this area:
  - **The work folder.** Each Agent has its own folder in the Company's work folder (`lib/messages/en.json`, `agentLibraryHint`: “Files in {0}’s folder in the company’s work folder”). An Agent's Library shows it. A project here is one folder in it.
  - **The eight look colours** of the Agents' faces (`lib/agent-look.ts`: indigo, violet, sky, teal, jade, rose, dusk, slate; “none is orange, which means ‘waiting on you’”). The build reads them from the product.
  - **The sidebar, its rows and its ⋯**, the head, the box, group 6's confirm and group 7's menus.
  - **Icons** from `components/shell-icon.tsx`, read by the build: `folder`, `trash`, `pencil`, `eye`, `spark`, `download`, `bulb`, `alert`, `restore`, and as before `at`, `slash`, `clip`, `gear`, `team`, `user`.
- What the product does not have, so all of it is drawn as new and listed in PROPOSALS.md:
  - projects;
  - opening a folder as a project;
  - IDEA.md and Generate idea;
  - importing a session;
  - the floating box.
- **The words.** GLOSSARY.md lists “project” under _Avoid_ for a **Business line**. The brief names this group “projects”, so the word is used here, but only for one thing: **a person's own group of Conversations around one folder of an Agent's work folder.** It is never a part of the Company's business, never on the board and never shared. Whether this is the right word, or whether it should be “folder” or something else, is the first question in PROPOSALS.md. “Session” appears only for the other app's file. Once imported, it is a Conversation.
- From the earlier groups:
  - groups 3, 5, 2, 6, 1, 7 and 4 give the shell, sidebar, head, box, faces, icons, small controls, menus, the short line at the top and the demo control;
  - group 6 gives the row under a reply and the confirm dialog;
  - group 7 gives each row's Agent face, the phone's head, and the menus placed beside their button (sheets on a phone);
  - group 4 gives the rows' end, the head's end, the fields and the short line over the whole screen.

  They are the same code, so the eight files read as one product.

## Decisions

### “The coding things”
- I read the request's “the coding things” as the brief's work-folder items for this group: a folder of the Agent's work folder opened as a project, the idea (IDEA.md) and importing a session from another app. The brief lists nothing else for group 9. The file's “Not drawn” line says that anything more, such as a terminal, a file diff or a code editor, is not drawn.

### Projects in the sidebar
- **Where:** a **Projects** section between the Agents and the Conversations, with a + at its end.
- **What a project is:** one folder of one Agent's work folder, with the person's Conversations about it. Its Conversations are with that Agent: Tidewater launch is in Mira's folder, Brand voice in Lead's.
- **A row:** the colour mark, the name, the number of Conversations and a small arrow. On hover and focus the ⋯ takes the place of the number and arrow, as on group 7's Conversation rows. Pressing the row folds or opens its Conversations, which sit under it on a hairline.
- **The Conversations in no project** stay in the list below (Today, Yesterday, Earlier), as before. A Conversation shows in one place only.
- **Active:** the project of the open Conversation. Its name is bold, it is open, and the open Conversation in it has the product's current-row ground. The row's name says “the open Conversation is in it” to a screen reader. Colour is never the sign.
- **Hidden:** hidden projects fold into one row at the end, “Hidden · 2”, with Show (then Fold). Shown, they list under it in a quieter grey, and their ⋯ has “Show in the list”. A hidden project keeps its folder and its Conversations.
- **The ⋯ menu:**
  - New Conversation in this project (“With Mira, in this folder”);
  - Rename;
  - Colour;
  - The idea (“IDEA.md, what this project is for”);
  - Hide;
  - Delete project, last and red.

  The arrow keys move through it, swatches too. Esc closes it and puts the focus back on ⋯.
- **New Conversation in this project:** it opens at the top of the project with its Agent. The head shows the project before the title and the folder's path at its end. The empty thread says “New Conversation in Tidewater launch” and “Mira works in mira/tidewater/launch and reads its IDEA.md first.” With no idea yet, it says so and offers “Write the idea”. The box asks “Ask Mira about Tidewater launch”, and the first message names the Conversation.
- **Rename in place:** the row becomes a field with the name selected. A line under it says “Enter to save · Esc to cancel”. Leaving the field saves too, and an empty name keeps the old one.
- **Colour:** the menu's Colour row holds the eight look colours as 24px squares, each named (Indigo, Violet, Sky, Teal, Jade, Rose, Dusk, Slate). The chosen one has a ring and a tick. The mark changes at once. The colours are the faces' own, so no project is ever orange, the product's colour for waiting on you. None of the eight is the accent, which stays the unread colour (round 6).
- **Delete:** group 6's confirm, as an alert dialog with the focus on Cancel. Its words: “Delete “Brand voice”?” and “The files stay in Lead’s work folder, in lead/brand-voice. Its 2 Conversations move back to your list.” Then the project is gone, its Conversations are back in the list by their day, and the short line says “Deleted “Brand voice”” with **Undo** for 8 seconds. The focus moves to Undo. Undo puts back the project, its place, colour, idea and Conversations.

### A folder opened as a project
- **The + beside Projects** opens a small menu: “Open a folder as a project · A folder in an Agent’s work folder” and “Import a session · From another app, as a Conversation”.
- **The picker**, group 6's dialog made wider:
  - whose work folder (Mira, Lead, Juno, with their faces);
  - where you are (“Mira’s work folder › tidewater”);
  - the folders, each with its number of files or folders. A folder with folders in it opens with its arrow.
- A folder that is already a project can't be chosen again, and says which project it is.
- The line at the foot says what will happen: “The project takes the folder’s name, “spring-plan”. Mira works in mira/tidewater/spring-plan.”
- **Opened:**
  - the project is at the top of Projects, named after its folder;
  - it gets the first colour no other project has;
  - a new Conversation is open in it, and the short line says ““spring-plan” is a project now”.

  Rename gives it a friendlier name; the path stays the folder's.
- **The path stays in view** in every Conversation of a project:
  - on a desktop, a pill at the end of the head with the folder mark and the path, beside the bulb for the idea;
  - on a phone, on the head's second line, after the project's name.

  The path is set in a monospace face, left to right in every language. Pointing at it shows the whole path and whose folder it is.

### The idea (IDEA.md)
- **Opened** from the bulb in the head, from the ⋯ menu, or from a new Conversation's “Write the idea”. It is a panel beside the thread on a desktop, 480px, and a full screen on a phone. The head says “The idea IDEA.md”, the project, and “Mira reads it first in each Conversation of this project.”
- **Empty:** “No idea yet”, what it is for, and two ways in, the primary **Generate idea** and **Write it yourself**.
- **Writing itself:** the words come in as the Agent writes them, with a caret. The line at the foot says what it reads (“Mira is writing the idea from 12 files and 3 Conversations…”), with her face working. **Stop** keeps what is written so far.
- **Written:** a plain text field with the Markdown as it is stored in the folder. It saves as you type: “Saving…”, then “Saved” with a tick. There is no Save button; the file in the folder is the one the Agent reads.
- **Generate again** asks first, in the panel: “Replace this idea? Mira writes a new one from the folder and the Conversations. The one here goes, with your edits.” Keep this one, or Replace it. The field is read-only while the question is open. Esc keeps it.

### Importing a session
- **The dialog** says what happens: “A session from another app comes in as a Conversation here, with its messages in order.” It asks two things, with defaults: who continues it (the open Conversation's Agent) and in which project (None).
- **Choose a file:** a dashed drop area, “Drop the session file here”, or **Choose a file**, then “A session exported as .json or .jsonl, up to 20 MB”. The limit is the product's 20 MB a file. While a file is dragged over it, it turns solid and says “Drop to import”.
- **Progress:** the file with its size and “Reading messages · 5 of 8”, with a bar (a progressbar with its value). Cancel adds nothing.
- **Done:** the dialog closes and the new Conversation opens. It takes the session's own title, “Reels for the launch”. Its first line says where it came from, “Imported from Hermes Desktop · 8 messages”, then the file's name and that the messages keep their times. From there it is an ordinary Conversation. Naming Hermes Desktop is only the sample file's own word for its app.
- **Not a session:** the file in red with a cross, and an alert, “This file is not a session. It has no messages to bring in.”, with what to do next and **Choose another file**. A file over 20 MB is refused the same way, with its own line.
- **What counts as a session**, in the working screen: a JSON list of messages, a JSON object with `messages`, or one JSON message per line. Each message has a role (user, or the other app's assistant) and its text. The real format list belongs to the Engine (PROPOSALS.md).

### The floating box
- **Docked, with its grip:** a 32×4px bar centred on the box's top edge, in a 48×24px button named “Float the box”. It shows on hover and focus. Its tip says “Drag it anywhere over the thread, or press it. While it floats, the arrow keys move it and Esc docks it.”
- **Lifted while dragged:**
  - the box lifts with the modal shadow and a 1px ring, grown by 1.5%, and follows the hand;
  - its bar says “Moving”;
  - the place it left is a dashed target the box's own height: “Drop here to dock”.
- **Floating:** let go anywhere else and it floats there, 480px wide, over the thread, which now runs to the foot of the screen. It is the same box, with the same focus, caret and words, and it works as it always does. A bar at its top holds the grip (“Move the box”), “Floating over the thread” and **Dock**.
- **Docking back:** dragged near the target, the target turns solid with “Release to dock”, and letting go docks the box. Dock does the same in one press. The focus goes back to the grip.
- **The keyboard:**
  - Enter on the grip floats the box;
  - the arrow keys move it 16px, or 64px with Shift;
  - Esc or Dock docks it.

  Every move is kept inside the Conversation.
- **At 390 it stays docked:** no grip, no bar, no target. A window narrowed while the box floats docks it.

### Roles
- Projects, the idea, importing and the floating box belong to a person's own Conversations. They work the same for an Administrator, a Manager and a Contributor, so every frame is drawn for Nour Haddad, a Manager.
- A Viewer has no private Conversations, so there is no Viewer frame.

### Colour, type, motion, access
- Greys carry everything. The only other colours:
  - the faces;
  - the project marks and swatches, from the faces' eight colours;
  - `--gw-danger-text` for Delete project and the refused file.

  Each comes with words.
- Type is IBM Plex Sans Arabic (`--gw-font`), embedded as in the earlier groups. Paths and file names are in the monospace stack the earlier groups use for code.
- Motion uses only the system's tokens:
  - 150ms for hover, press, the grip and the swatches;
  - 200ms for rows, the target, the floating box and the lines rising in;
  - 280ms for the idea panel, and for sheets on a phone;
  - the spring for a swatch's tick.

  Under reduced motion nothing moves, and Generate idea writes the idea at once. Gallery frames are still pictures.
- **Keyboard:**
  - every control has a name;
  - menus, swatches, the picker's Agents and folders move with the arrow keys;
  - Esc closes the open menu, dialog or panel and puts the focus back on what opened it;
  - every change of state is spoken (“Deleted Brand voice…”, “spring-plan is a project now…”, “Saving…”, “Release to dock”).
- **Phone:**
  - rows, menu items and fields are 44px or more;
  - swatches are 36px in a 44px band;
  - the picker's rows are 52px;
  - dialogs and menus are sheets from the bottom, and the idea fills the screen.
- Layout uses logical properties, so right-to-left will work later. The box floats from the start side, the arrow keys follow the reading direction, and the picker's arrows and the folded project's arrow turn round under `dir="rtl"`.

### The demo control
- Above the working screen, a dashed box is part of the page, not the app, and says so. Its controls:
  - **Import: a session export:** the sample `reels-for-the-launch.json`, 8 messages.
  - **Import: a file that is not a session:** the sample `stockist-addresses.csv`.
  - **Start again.**
- A JSON file from your own disk, chosen or dropped on the dialog, is really read.
- The preview cannot reach a real work folder, so the picker shows a sample of three Agents' folders. Generate idea writes a fixed sample idea.

## Content
Everything is made up:
- the Company Saltmarsh Studio and the brand Tidewater Cold Brew;
- Nour Haddad and the Agents Mira, Juno and Lead;
- the projects, the folders and their files;
- the ideas and the imported session.

No real company's price, result or testimonial appears. Hermes Desktop is named only as the app the sample session says it came from.
