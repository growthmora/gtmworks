# Brief: "The Conversation itself" for gtmworks

You are designing eight groups of screens for gtmworks, one group per design round. Each round names its group; draw only that group in that round.

## What gtmworks is

A self-hosted marketing workspace where a company's people work with AI Agents. A **private Conversation** is one person's exchange with one Agent: the person asks for marketing work, follows what the Agent is doing, steps in, and reviews the result. The people are marketers and managers, not developers.

The power being drawn is Hermes Desktop's chat. **Its look is not a reference.** Omar does not like it. Draw everything in gtmworks's own identity.

## Words (use exactly these on screen and in labels)

- **Conversation**: a person's private exchange with an Agent. Never "chat", "thread" or "session".
- **Team chat**: the one chat a whole team shares with an Agent.
- **Agent**, **Main Agent**, **Skill**, **Company**, **Member**.
- **Turn**: one message a person sends and everything the Agent does until its reply ends.
- **Step**: one tool call inside a Turn, shown under the reply's sender line. It has a plain label from the Engine ("Searching the web", "Writing", "Running"), and its raw detail is one press away.
- **Steer**: a message sent into a running Turn to change its direction without stopping it.
- **Queued message**: a message sent while a Turn runs, waiting its own Turn.
- **Permission request**: the Agent stops and asks before an action. Choices: "Allow once", "For the rest of this Conversation", "Always allow" (Administrators and Managers only), "Don't allow".
- Roles: **Administrator**, **Manager**, **Contributor**, **Viewer**.

## The base and the design system (read first, never write into them)

1. The approved gtmworks prototype, read-only: `/home/omar/workspace/design/od-data/projects/d893e749-4fc3-4190-9c99-3e2e6d00bd64/` (`index.html`, `app.js`). Its Conversation screen (the thread, the reply with its Steps, the box, the sidebar with the Conversations list) is the base every state here is drawn on.
2. The gtmworks design system, read-only: `/home/omar/workspace/design/od-data/projects/aa4e0f33-b061-4bf5-89bc-83a9120ba4a5/DESIGN.md`.
3. The product's current design system and frozen references: fetch a read-only copy of the public repo into `reference/repo/` in this project (`git clone --depth 1 https://github.com/growthmora/gtmworks reference/repo`) and read `DESIGN.md`, `design-reference/`, `design-reference-card/`, `design-reference-orb/`, and the Conversation's own styles and components under `app/`. Where the repo's `DESIGN.md` and the older project copy differ, the repo wins. If the clone fails, work from 1 and 2 and say so in `NOTES.md`.

Copy the tokens you use into `tokens.css` in this project. Use only existing tokens, fonts, radii, spacing and motion. A token or component the design needs and the system lacks is written in `PROPOSALS.md`, clearly labelled, never added silently.

## Rules for every round

- **English, dark theme only** (the Arabic wording and the light theme are on hold by Omar's decision). Use logical CSS properties so right-to-left works later.
- Two widths for every state: **1440** (desktop) and **390** (phone).
- One self-contained HTML file per group, named as in the list below, with no external requests. Each file has two parts: (a) a working Conversation screen where the states can be reached by acting (press, type, hover), and (b) a **state gallery** below it: every state of the group's list, each in its own labelled frame at both widths.
- Every state in the group's list is drawn. A state you could not draw is listed at the top of the file under "Not drawn" with the reason.
- Realistic marketing content: campaign briefs, ad copy, content plans, reports. Never invent a real company's prices, results or testimonials; use plainly fictional names.
- No photos or likenesses of people. Agents keep their orb faces from `design-reference-orb/`.
- Few words on screen, plain ones. No developer jargon where a plain word exists.
- Keyboard reachable, visible focus, 44 px tap targets on the phone, contrast as the design system asks.
- Where a state depends on the person's Role, draw it for each Role that differs and label the frame with the Role.
- Motion follows the design system's motion tokens and respects reduced motion.
- Keep `index.html` as a plain list linking the group files that exist so far.
- Build in full without stopping to ask. Decisions you had to take go in `NOTES.md`.

## The eight groups

### 3. `3-steer-queue-shelf.html` — the strip above the box while the Agent works
- The Steer button, and a steer that landed in the thread as the person's own message at the place it landed.
- The queue panel: "N queued", expanded and collapsed, a row's preview; editing a queued message back in the box ("Editing queued message"); delete; "Send next"; steer with a queued message; the queue paused after Stop, with Resume; a send held while a reply is paused for its continuation.
- The shelf: background processes (running, exit code, stop, dismiss); the goal bar (active, blocked, done, turn count, criteria, wait condition, pause, resume, clear); the Agent's todo list with progress; the note "Will resume when N background tasks finish"; the shelf hidden.
- "Tasks completed" on a Conversation's row in the list.

### 5. `5-reading-a-reply.html` — the reply itself
- A reply as Markdown: headings, lists, a table with copy, a code block with copy, terminal colour, a file link.
- The Agent's thinking: "Thinking" while it streams, then "Thought for 12s" or "Thought briefly", folded and open.
- A Step line with the Engine's plain label, and the same Step opened: its arguments, raw answer and output, with copy buttons (command, output, query, path, link, code). A Step with no label shows the tool's name. States: running, Done, Skipped, failed.
- The sub-agent card with its relayed stream; the "N files changed" card.
- An embedded preview of a file or page; an artifact card ("Generating… N lines", version badge, Open); a rich embed (diagram, video, link card) with its consent prompt before anything loads from outside.
- A long message folded with "Expand message"; the line for a compacted message that can no longer be shown.
- A question of several parts: "2 of 3 answered", Skip, "Confirm and continue".
- A Permission request with its four choices, for a Contributor (no "Always allow") and for a Manager.

### 2. `2-commands-skills-search.html` — "/", "@", help and search
- "/" in the box: groups (commands, Skills, Agents), the most used first, narrowing while typing; a Skill dropped into a message as a chip; arguments completing after a command.
- A command that the person's Role does not allow: absent from the list, and when typed, a line that says who can run it. Draw for a Contributor, a Manager and an Administrator.
- "A command cannot be sent with an attachment."
- The "?" quick help panel: common commands and keys.
- "@" offering files, folders, links, images and tools, with its tip; a reference as a chip with its hover action (open, view).
- The one search box (Ctrl/Cmd+K): Conversations, views, actions, settings; empty state; no result.
- What a plugin adds around the box: a banner above it, an extra attach row, an action pill.

### 6. `6-acting-on-a-message.html` — the buttons under a message
- Copy and "Copy full response", with the confirmation.
- Regenerate.
- Editing a sent message, "rerun from this prompt", and back and forward between versions.
- Branch into a new Conversation.
- Reactions: the picker, a reaction on a message, the Agent's own reaction.
- A retry scheduled at a rate limit's reset: "Retrying at 3:10, in 12m", Cancel.
- What a Viewer sees in the Team chat: Copy only.

### 1. `1-box-draft-attachments.html` — the box
- "Restored your unsent message" with Undo; the line when its attachments could not be restored.
- Attachments in the box: a document, a PDF, a spreadsheet, an image, a link; the preview of each; "Could not preview".
- A large paste turned into a "Pasted content" attachment; an image pasted from the clipboard.
- "Drop files to attach"; "Drop to link this Conversation" (a Conversation dragged from the list).
- A file over the size limit refused with the limit.

### 7. `7-conversations-list.html` — the list and moving inside a long Conversation
- A pinned Conversation; unread dots; "Mark as unread / read"; "Mark all as read"; the unread count.
- Filter and sort controls: status (running, waiting on you, idle), Agent, archived; by updated, created, tokens.
- The timeline rail of the person's prompts; the current prompt kept in view over a long answer; "Scroll to bottom" with a count of new messages.
- An empty result of a filter.

### 4. `4-voice.html` — voice
- Dictation started and stopped by a shortcut, with its status.
- "Read aloud" on a reply, stop, "Reading aloud"; the box's switch to read every reply aloud.
- A Member's own voice preferences: how long a pause ends their turn, the thinking sound, the longest recording.
- A live voice conversation: listening, the Agent speaking, mute, "Stop listening and send", End.
- The wake word's ear button and its status.
- What a Member sees when no voice engine is set up ("An Administrator sets this up"), and the Administrator's switch for the live voice engine that says it is billed by the minute on the Company's own key.

### 9. `9-projects-floating-box.html` — projects and the floating box
- Projects in the sidebar: name, colour, active, hidden; "New Conversation in this project"; rename; delete with the line that the files stay.
- A folder of the Agent's work folder opened as a project.
- The project's idea editor (IDEA.md) with "Generate idea".
- Importing a session from another app: choose a file, progress, done, "This file is not a session".
- The box dragged out of its dock, floating, and docked again; at phone width it stays docked.
