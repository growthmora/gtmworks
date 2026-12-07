# The Conversation itself: the baseline on the build before the spec (#1461)

**0 of 7 tasks pass.** Measured on 2026-12-04 on `main` at `c978a8eda98313837d6c5ec158a4bc519011c3ee`, before any
ticket of spec #1460 is built. Of the 100 behaviours the 2026-12-03 inventory lists under "The Conversation itself",
**97 are still missing on that build**: 78 wholly, 19 in part. 3 are there. This is the first of the spec's three
measurements. The second is at the spec's acceptance (`conversation-itself-acceptance.md`, #1510), the third 30 days after the first production release that carries it.

## How it was measured

- **Who and where.** `manager@example.com` is a Manager of RS Learning, the seeded test Company. The walk runs in one new
  private Conversation of theirs with Lead, on the local install `npm run cloud:up` starts (`docs/agents/cloud-verify.md`).
  Chromium is driven by Playwright and clicks and types as a person would. The walk is `conversation-itself/walk.mjs`
  beside this file. It was run four times, and the last three runs gave the same result.
- **The Engine.** The Engine is `cloud:up`'s fake Hermes (`tests/fake-hermes.mjs`), so there is no model, no key and no
  outside call. For the walk, three lines were added to `scripts/cloud-hermes.mjs` and then taken out, never committed.
  With them a Turn makes three Steps a few seconds apart, and its reply has a heading, a table and a list, as a real
  Agent's reply has:

  ```js
  fake.settings.liveSteps=()=>[{tool:'browser_navigate',preview:'https://example.com/pricing'},{tool:'terminal',preview:'chromium --headless --dump-dom https://example.com'},{tool:'write_file',preview:'/workspace/report.md'}];
  fake.settings.livePace=4000;
  fake.settings.reply=input=>`## Pricing summary\n\nReply to: ${input.slice(0,80)}\n\n| Plan | Price |\n|---|---|\n| Basic | 10 |\n| Pro | 20 |\n\n- one\n- two`;
  ```

- **When a task passes.** As the spec says: every step is completed inside gtmworks, without leaving it for another
  Hermes surface, and without losing the request, the live progress or the reply, a page reload mid-Turn included. The
  walk does not reload mid-Turn, because every task fails earlier. The later measurements add that reload. A step that
  cannot be checked on a local install is recorded as not checked, and is neither done nor failed. A task fails at the
  first step that could not be done.
- **The 100 behaviours.** The inventory file (vault `played-user/desktop-inventory-2026-12-03/groups.md`) cannot be
  reached from a cloud session. The 100 are therefore the 100 inventory IDs the spec's stories cite. They were checked
  again in this build's code (file and line below) and, where a task reaches one, on the page. Each is grouped under the
  spec part that cites it. The four IDs cited only under Out of Scope are grouped where their part of Hermes is:
  A32, A64 and A70 under Commands and Skills, B84 under The list. A behaviour that is only partly there counts as still
  missing.

## The seven tasks

| # | Task | Result | Failed at | What the page did |
|---|---|---|---|---|
| 1 | Writing | failed | Paste an image into the message | A 3,690-character message fits in the box. A pasted image is not attached, because the box takes no pasted file. A PDF chosen from "+ → Attach" is refused: "The agent can't read that kind of file yet. Attach a PNG, JPEG, GIF or WebP image." Closing the page and opening it again empties the box: the draft is gone, so there is nothing to send. |
| 2 | Commands and Skills | failed | Type "/" and see the list | For a Manager, "/" opens nothing. The only command in the box is gtmworks's "/agent", and only an Administrator gets it. No Skill can be picked, so running one was not reached. |
| 3 | Queue and steering | failed | Steer the Agent another way while it works | While the Agent works there is no Steer. A typed `/steer …` shows in the transcript as a plain message of the person's. That message waits in the transcript with "It'll read this after the current reply". There is no queue above the box, and no way to edit or remove a queued message. Stop ends the running Turn, but the Agent goes straight on with the queued message. On this fake Engine, "Stopped" showed on the page only 140 seconds after the press, once the queued Turn had ended. |
| 4 | Voice | failed | Hear the reply read aloud | A reply has no Read aloud, and there is no setting to read every reply. Dictating was not checked. The mic records (dictation is built, vault decision 0075), but an Arabic transcript was not checked, because it needs the Company's speech-to-text provider, and a local install makes no outside call. |
| 5 | Reading a reply | failed | Follow the Steps under Hermes's own plain labels | A live Step reads the tool's raw name and the Engine's preview: "terminal · chromium --headless --dump-dom https://example.com". A finished Step reads only the raw name: "browser_navigate", "terminal", "write_file" (#1329). A Step line opens nothing. The reply is plain text, with "## Pricing summary" and the table's pipes shown as typed: no heading, no table. |
| 6 | Acting on a message | failed | Copy a reply | A reply has no Copy and a sent message has no Edit. Neither has Branch. The Conversation's menu holds Rename, Archive, Export and Delete. |
| 7 | The list | failed | Pin it | Rename works, and the sidebar search finds the Conversation by its new name. The row's menu holds Rename and Archive only: no Pin and no "Mark as unread". |

## The 100 behaviours, by group

| Group | Still missing | of which wholly | of which in part | There | Total |
|---|---|---|---|---|---|
| Writing (group 1) | 14 | 11 | 3 | 0 | 14 |
| Commands and Skills (group 2) | 23 | 19 | 4 | 0 | 23 |
| Queue and steering (group 3) | 14 | 12 | 2 | 0 | 14 |
| Voice (group 4) | 11 | 9 | 2 | 1 | 12 |
| Reading a reply (group 5) | 12 | 7 | 5 | 0 | 12 |
| Acting on a message (group 6) | 6 | 5 | 1 | 0 | 6 |
| The list (group 7) | 9 | 8 | 1 | 2 | 11 |
| The move (first part) | 1 | 0 | 1 | 0 | 1 |
| Coding and Desktop-window things (last part) | 7 | 7 | 0 | 0 | 7 |
| **Total** | **97** | **78** | **19** | **3** | **100** |

The three that are there are rename (B74), export (B77) and the Company's speech-to-text settings (D36). Rename and
export still run on today's routes, not the socket's.

| ID | Group | Behaviour (short) | Verdict | Evidence |
|---|---|---|---|---|
| B21 | The move (first part) | Question of several parts ("2 of 3 answered", skip one, confirm and continue) | partial | app/question-card.tsx:1-22 answers one Engine question per card (single pick or several picks of one question, #648; typed answer); no multi-part question, no "N of M answered", no skip. Searched "skip", "answered" in lib/messages. |
| A96 | Queue and steering (group 3) | Steer button and typed /steer into the running Turn | missing | lib/conversation-steer.ts:10 "steers" only means stop/answer/permit; composer (app/conversation-composer.tsx:135-263) has no Steer button; lib/composer-mentions.mjs:8-12 commandList holds only /agent. |
| B59 | Queue and steering (group 3) | Typed /steer, /undo, /retry, /queue with their notices | missing | No typed command besides /agent (lib/composer-mentions.mjs:8-12); typed text is sent as a message. (Buttons "Try again" exist for unfinished/no-reply turns, conversation.tsx:743-744, but not as /retry.) |
| A98 | Queue and steering (group 3) | Queue shown above the box: "N queued", expand/collapse, row previews | partial | A message sent mid-Turn is sent to the Engine, which queues it; it is drawn in the transcript with a clock chip "It'll read this after the current reply" (app/conversation-thread.tsx:157,215,228; conversation.en.json:3). No queue shelf above the box, no count, no expand/collapse. |
| A99 | Queue and steering (group 3) | Edit a queued message back into the box | missing | Queued message is already posted to the Engine; no edit affordance (conversation-thread.tsx:215-233). |
| A100 | Queue and steering (group 3) | Delete a queued message | missing | No delete on a queued row (conversation-thread.tsx:215-233). |
| A101 | Queue and steering (group 3) | "Send next" on a queued message; steer with a queued one | missing | Not found. |
| A102 | Queue and steering (group 3) | Queue pauses on Stop, with Resume | missing | Stop (conversation.tsx:629) stops the Run only; Engine then runs the next queued Run (conversation.tsx:430-449 follows the next Run); no pause/Resume. |
| A105 | Queue and steering (group 3) | Send held in queue while a reply is paused for its continuation | missing | Not found. |
| A107 | Queue and steering (group 3) | Queue survives a reload and a change the next Turn will take | partial | Accepted/queued sends are kept in the tab's sessionStorage and redrawn on reload (lib/sending.ts:14-44, `queued`), and the Engine holds the queued Run; no per-queue change carried to the next Turn, other tabs/devices only see it once the Run starts. |
| A133 | Queue and steering (group 3) | Background processes listed with state/exit code, stop, dismiss, "resumes when they finish" | missing | grep process/background in conversation libs and components: nothing. |
| B11 | Queue and steering (group 3) | (with A133) background process list / Turn resumes note | missing | Same as A133. |
| A134 | Queue and steering (group 3) | Goal bar: state, turn count, criteria, wait condition, pause/resume/clear | missing | grep goal: nothing in conversation code. |
| B12 | Queue and steering (group 3) | Agent's todo list with progress; "Tasks completed" on the row | missing | grep todo: nothing. |
| A138 | Queue and steering (group 3) | Hide/show the shelf | missing | No shelf exists. |
| B16 | Reading a reply (group 5) | Reply drawn as Markdown (headings, lists, tables+copy, code+copy, terminal colour, file links) | partial | Reply body is plain text with only links made clickable (bare URLs and [text](url)) — app/conversation-thread.tsx:56-80, 240 `linked(message.body)`. No markdown lib in deps (grep react-markdown/remark/marked: none). Files handed over shown as chips (app/reply-files.tsx). |
| B4 | Reading a reply (group 5) | Agent's thinking as a folded "Thought for 12s" block | missing | Only a live "Thinking" status word before first step (app/run-activity.tsx:40-53; conversation.en.json:31); reasoning is not read from the session (grep reasoning in lib/conversation-messages.ts: none). |
| C35 | Reading a reply (group 5) | Own preference to fold thinking by default | missing | No thinking block, no preference. |
| B6 | Reading a reply (group 5) | Open one Step: arguments, raw answer, output; copy command/output/path/etc. | partial | Steps list opens/closes as a whole; each line shows tool name + Engine preview (e.g. the command) and Done/Skipped (app/run-steps.tsx:15-38). No per-Step open, no arguments/output, no copy (grep clipboard in app: only app/settings-backup-copy.tsx). |
| B10 | Reading a reply (group 5) | Sub-agent's work as a card with relayed stream | missing | grep delegate/subagent: nothing. |
| B13 | Reading a reply (group 5) | "N files changed" card closing a Turn | missing | Not found. |
| B15 | Reading a reply (group 5) | Previews embedded in a reply (a file, a web page) | partial | Files the Agent hands over (MEDIA: tags) are drawn under the reply as chips, images as thumbnails, opened by a private route (app/reply-files.tsx:8-27, lib/reply-files.mjs). No embedded file/web-page preview in the reply. |
| G19 | Reading a reply (group 5) | Artifact cards (code, interactive page, SVG) with Open, sandboxed | missing | Not found; lib/attachments.mjs:5-7 deliberately downloads SVG/HTML rather than show it. |
| B17 | Reading a reply (group 5) | Rich embeds (Mermaid, SVG, video, link cards) with consent before external loads | missing | grep mermaid: none; links are plain anchors; no embed/consent. |
| B50 | Reading a reply (group 5) | Long message folded with "Expand message" | missing | grep Expand: nothing in conversation code. |
| B61 | Reading a reply (group 5) | Plain line where a compacted message cannot be restored | partial | The Engine's compaction summary is drawn as a quiet line "The Engine's summary of earlier messages" with its text (app/conversation-thread.tsx:214; lib/conversation-messages.ts:19,43; conversation.en.json:7). No specific "cannot be restored" line. |
| B64 | Reading a reply (group 5) | "Switch to <model>" on usage-limit error; until then the error names the limit | partial | The "as today" half exists: a model refusal names its cause, reset time and ran-out accounts (conversation.tsx:577; app/model-line.tsx via conversation-thread.tsx:261). No one-press Switch (and no per-Conversation model, #1095). |
| A35 | Commands and Skills (group 2) | "/" lists Engine commands the Role allows, narrowing; Skills appear live, run from box / as chip | partial | "/" opens a suggestion list narrowed as typed (app/conversation-composer.tsx:90-97,177-185), but it holds only gtmworks's own "/agent" for an Administrator, nobody else gets any (lib/composer-mentions.mjs:8-12). No Engine commands, no Skills, no chips. |
| A36 | Commands and Skills (group 2) | Skills in their own group, most-used first | missing | No Skills in the "/" list (lib/composer-mentions.mjs:8-12). |
| A38 | Commands and Skills (group 2) | Argument completion after a command | missing | tokenAtCaret closes the list on a space (lib/composer-mentions.mjs:14-19). |
| A39 | Commands and Skills (group 2) | Command sent with an attachment refused with reason | missing | No command handling on send (conversation-composer.tsx:222-236). |
| A40 | Commands and Skills (group 2) | "?" opens quick help; /help lists what I can use | missing | Not found. |
| A42 | Commands and Skills (group 2) | Esc cancels the running Turn (chat focused) and closes the list | partial | Escape closes the "/"/"@" list keeping text (conversation-composer.tsx:198) and cancels dictation (composer-mic.tsx:268); Escape does not stop the Turn (Stop is only the stop-square button, conversation-composer.tsx:254). |
| A29 | Commands and Skills (group 2) | "@" offers files, folders, links, images, tools | partial | "@" opens a list, but it offers only the Agents the Member sees (conversation-composer.tsx:88-97, menu "Call an Agent"); no files/folders/links/images/tools. |
| A31 | Commands and Skills (group 2) | Tip that says what "@" offers | missing | No tip found. |
| A54 | Commands and Skills (group 2) | /bg | missing | Only /agent exists (lib/composer-mentions.mjs:8). |
| A55 | Commands and Skills (group 2) | /btw | missing | Same. |
| A56 | Commands and Skills (group 2) | /agents | missing | Same. |
| A65 | Commands and Skills (group 2) | /plan | missing | Same. |
| A66 | Commands and Skills (group 2) | /moa | missing | Same. |
| A82 | Commands and Skills (group 2) | /bundles, /suggestions (as cited) | missing | Same. |
| A83 | Commands and Skills (group 2) | /blueprint (as cited) | missing | Same. |
| A90 | Commands and Skills (group 2) | /whoami | missing | Same. |
| A53 | Commands and Skills (group 2) | /pause and /pause off (emergency stop of new work) | missing | Same; no typed pause. |
| A81 | Commands and Skills (group 2) | /skills pending\|approve\|reject\|diff | missing | Same (Skill review exists elsewhere in Settings, not as a command in the Conversation). |
| A148 | Commands and Skills (group 2) | One Ctrl/Cmd+K search over Conversations, views, actions, settings | partial | Sidebar magnifier narrows recent chats by title (app/sidebar-search.tsx:9-27, lib/sidebar.mjs matchChats); All conversations searches titles (all-conversations.tsx:40-49); Settings has its own find (settings-nav.tsx:51). No Ctrl/Cmd+K, no single palette over views/actions/settings (grep 'k'/KeyK: none). |
| A21 | Commands and Skills (group 2) | Plugin-added UI around the box (banner, attach row, action pill) | missing | Composer has fixed parts only (conversation-composer.tsx:243-263). |
| A32 | Commands and Skills (group 2) | @git, @diff, @staged (out of scope) | missing | "@" offers Agents only. |
| A70 | Commands and Skills (group 2) | /rollback of file checkpoints (out of scope) | missing | Not found. |
| A64 | Commands and Skills (group 2) | /review (out of scope) | missing | Not found. |
| B46 | Acting on a message (group 6) | Copy on a reply; "Copy full response" | missing | grep clipboard: only app/settings-backup-copy.tsx; no copy on a reply (conversation-thread.tsx:234-251). |
| B45 | Acting on a message (group 6) | Regenerate on a reply | partial | No Regenerate on a finished reply (grep regenerate: none). "Try again" reruns the person's message only on a stopped/failed turn or a message with no reply (conversation.tsx:710-728, 743-744; conversation-thread.tsx:258-262,268-273). |
| B49 | Acting on a message (group 6) | Edit a sent message and rerun; go between versions | missing | Person's bubble has no actions (conversation-thread.tsx:215-233). |
| B48 | Acting on a message (group 6) | Branch from a reply into a new Conversation | missing | grep branch: nothing in conversation code. |
| B51 | Acting on a message (group 6) | Reactions on a message; see the Agent's | missing | Not found. |
| B65 | Acting on a message (group 6) | Retry scheduled at rate-limit reset, with time and Cancel | missing | The reset time is named in the model line (resetsAt, conversation.tsx:577) but nothing schedules a retry; no Cancel. |
| A7 | Writing (group 1) | Unsent text kept per Conversation in the browser and brought back | missing | No draft storage (grep localStorage: none in composer; sessionStorage only for read pages/sends). Only text typed before hydration is kept (conversation-composer.tsx:157) and a refused send is put back (line 235). |
| A8 | Writing (group 1) | Restore notice with Undo | missing | No draft restore. |
| A9 | Writing (group 1) | Line when attachments could not be restored | missing | No draft restore. |
| A10 | Writing (group 1) | Up/Down in empty box walk through sent messages | missing | typeKeys handles arrows only while the suggestion list is open (conversation-composer.tsx:193-201). |
| A11 | Writing (group 1) | Box's own undo and redo | partial | Only the browser's native textarea undo/redo; no composer-level undo stack (conversation-composer.tsx: no undo handling). |
| A12 | Writing (group 1) | References shown as chips with an action on hover | missing | @mentions/commands are inserted as plain text (insertToken, lib/composer-mentions.mjs:22-25). Only attached images get a name chip with a remove cross (conversation-composer.tsx:284-289). |
| A13 | Writing (group 1) | Paste over 3,000 chars becomes a "Pasted content" attachment | missing | No onPaste handler anywhere (grep onPaste: none). |
| A14 | Writing (group 1) | Image pasted from clipboard attached | missing | No onPaste handler. |
| A15 | Writing (group 1) | Drag files onto the box | missing | No drop handlers in composer (grep onDrop/dragover: only components/paperclip/KanbanBoard.tsx). |
| A16 | Writing (group 1) | Drag a Conversation onto the box to link it | missing | Same. |
| A17 | Writing (group 1) | :smile: shortcodes to emoji | missing | grep emoji/shortcode: nothing relevant. |
| A24 | Writing (group 1) | Attach any file (documents, PDFs, spreadsheets, text) | partial | "+" > Attach a file accepts images only: png, jpeg, gif, webp (lib/attachments.mjs:5-6,53 imageTypes; conversation-composer.tsx:245 accept=imageTypes); others refused "attachTypeRefused" (lib/attachments.mjs:68-73). Max 5 files, 20 MB each, 10 MB request. |
| A26 | Writing (group 1) | Attach a link whose page is fetched as context | missing | Not found. |
| A27 | Writing (group 1) | Preview an attachment before sending | partial | A chosen image is a thumbnail that opens large in the preview dialog before Send (conversation-composer.tsx:266-294, #1327); only images can be attached. |
| B79 | The list of Conversations (group 7) | Pin a Conversation to the top | missing | Row menus hold rename/archive (recent-chats.tsx:57-58) and export/delete (all-conversations.tsx:99-101); no pin. |
| B80 | The list of Conversations (group 7) | Unread dots, Mark as unread/read, Mark all as read | missing | A private Conversation's row has no unread mark and no menu item for one (recent-chats.tsx:57-58). The dot exists only on a Team chat's entry (app/team-chat-entries.tsx:20-23, #1028). |
| G67 | The list of Conversations (group 7) | Unread count in page title | missing | grep document.title: none. |
| B82 | The list of Conversations (group 7) | Filter and sort (status, Agent, archived; updated/created/tokens) | partial | All conversations has Current/Archived lists with counts and a title search (all-conversations.tsx:81-84,112-116); sidebar groups by day, newest first. No status/Agent filter, no sort choice. |
| B74 | The list of Conversations (group 7) | Rename stays | present | Rename from the chat head menu and the sidebar row (conversation.tsx:110-112; recent-chats.tsx:43,58; app/conversation-rename.tsx). (Not yet on the socket's methods.) |
| B77 | The list of Conversations (group 7) | Export stays | present | Export from the chat head and All conversations row (conversation.tsx:115; all-conversations.tsx:100; app/c/[slug]/conversations/[id]/export/route.ts). (Not yet on the socket's methods.) |
| B53 | The list of Conversations (group 7) | Timeline rail to jump between my prompts | missing | Not found. |
| B54 | The list of Conversations (group 7) | Current prompt kept in view over a long answer | missing | Transcript only sticks to the bottom (conversation.tsx:661-668); no sticky prompt. |
| B55 | The list of Conversations (group 7) | "Scroll to bottom" with a count of new messages | missing | grep scroll to bottom: none; the view auto-sticks only when within 80px of the bottom (conversation.tsx:730-731). |
| B84 | The list of Conversations (group 7) | Pull-request tag and filter on a row (out of scope) | missing | Not found. |
| D92 | The list of Conversations (group 7) | Stale Conversations auto-archived after N days | missing | grep auto-archive/stale: none for Conversations. |
| A112 | Voice (group 4) | Start/stop dictation by keyboard shortcut | partial | Dictation exists by the mic button (hold or click, app/composer-mic.tsx:8-12) and Escape cancels it (line 268); no keyboard shortcut to start/stop. |
| B47 | Voice (group 4) | Read a reply aloud, with stop | missing | No read-aloud on replies (grep speechSynthesis/read aloud in conversation code: none). Only Settings' Agent voice "Listen" sample (app/settings-agent-voice.tsx:46-60). |
| A121 | Voice (group 4) | Read-aloud status line | missing | Same. |
| D40 | Voice (group 4) | Own switch to read every reply aloud | missing | Same. |
| A118 | Voice (group 4) | Own voice prefs: pause length, thinking sound, longest recording | missing | Recording limit is fixed at 60 s (composer-mic.tsx:17 LIMIT_S); no Member preferences. |
| D44 | Voice (group 4) | (with A118) Member voice preferences | missing | Same. |
| D36 | Voice (group 4) | Speech-to-text options set once for the Company | present | Settings > Voice: provider, model, language, vocabulary, silence trim for every profile, Owner edits (app/settings-voice.tsx:11-15; lib/company-speech.mjs). |
| A114 | Voice (group 4) | Hermes's voice options set once for the Company | partial | Speech-to-text is Company-wide (settings-voice.tsx), but the spoken voice (TTS voice/speed) is per Agent (app/settings-agent-voice.tsx:9-13), and not every Hermes voice option is exposed. |
| A115 | Voice (group 4) | Live voice conversation (mute, stop-and-send, End, stop phrases, barge-in) | missing | Not found. |
| D41 | Voice (group 4) | Voice engine set up by an Administrator for live voice | missing | Not found. |
| D42 | Voice (group 4) | GPT-Live on the Company's own key, off until turned on | missing | Not found. |
| A119 | Voice (group 4) | Wake word with its status | missing | Not found ("wake" hits are the Agent screen, not voice). |
| A151 | Coding and Desktop-window things (last part) | Open a work-folder folder as a project; start a Conversation in it | missing | Not found (Agent Library lists files, no projects). |
| G81 | Coding and Desktop-window things (last part) | Projects in sidebar: name, colour, active, hide, delete-keeps-files | missing | app/sidebar-*.tsx: no projects. |
| G82 | Coding and Desktop-window things (last part) | Project idea (IDEA.md), "Generate idea" | missing | grep IDEA.md: none. |
| B95 | Coding and Desktop-window things (last part) | Import a Claude Code or Codex session | missing | Not found (Codex hits are model sign-in only). |
| A20 | Coding and Desktop-window things (last part) | Drag the box out of its dock | missing | Not found. |
| A89 | Coding and Desktop-window things (last part) | /pet, /hatch, /battery | missing | Only /agent command. |
| B93 | Coding and Desktop-window things (last part) | "Copy session ID" | missing | No such menu item (chat head menu: rename/archive/export/delete, conversation.tsx:112-116). |
