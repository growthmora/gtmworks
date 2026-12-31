# Where the Conversation's code lives

The Conversation's code is a file per concern (#1753), so two tickets that change two concerns of a Turn never edit one file, and one's merge leaves the other's pull request without a conflict. Read this map before you change the Conversation: add your code to the file of its concern, or to a new file beside them when it is a concern of its own, and add the new file's line here. `tests/conversation-shape.test.mjs` fails any of these files that grows past 600 lines, and any file in these places this map does not name.

## The Engine side: `lib/engine/turns/`

The socket holder (ADR 0046, #1473). `lib/engine/turns.mjs` only gathers the concerns' acts, so the code that drives a Conversation imports one module; its head comment says what the holder is.

| Concern | File |
|---|---|
| The socket every concern shares: one socket per Engine, a call and its answer, the frames taken, opened again after a drop | `socket.mjs` |
| The Conversations held in memory, found by gtmworks's own id, and the order sends and stops are written in | `chats.mjs` |
| Opening a Conversation's session for a Turn (resumed, or made); before a resume, gtmworks's plugin gives each sub-agent's row on its walk that lost the Engine's `_delegate_from` mark its mark back, so the resume lands on the Conversation's own session (`restoreSessionMarks`, `lib/engine/gtmworks-plugin/session_reads.py` `restore_marks`, #3558) | `open.mjs` |
| The session's model when a provider stops serving it: moved to the Agent's current model before a Turn, or the send refused (#2103), also when only another Provider lists a model of the same name (#4996, `lib/provider-models.mjs` providerSwitchOff) and when the Agent is itself still on the Provider switched off (#5014) | `turns/model.mjs` |
| A Conversation's own options and context gauge (#3707), read by its Agent's Activity Conversations section (#4042): its session's model, fast mode, reasoning display and context count, read with `session.usage`, or `session.context_breakdown` for a session with no model call since the Engine opened it (#5521), its thinking effort read, and its fast mode and reasoning display changed with `config.set` on the session alone. Effort and fast mode wait until a resumed session's agent is built (its build takes what the stored row holds, `built`) | `turns/options.mjs` |
| The model and the thinking level of one Conversation (#5604, ADR 0111): read from its stored session, picked on it alone for the next Turn, from both screens, or put back to its Agent's; a model change carries the level a person chose for the chat (`chats.mjs` `modelWords`), and none otherwise; who may is `lib/conversation-choice.ts`'s, and what the Engine asks of a pick `docs/engine-probes/conversation-choice.md`'s | `turns/choice.mjs` |
| Sending and queueing a message, the Engine's row of it, a send whose answer was lost | `send.mjs` |
| The person's message of each Turn, by the Engine's row and by its own uid, asked of gtmworks's plugin (`session-rows`, `lib/engine/gtmworks-plugin/session_reads.py` `rows_now`), and the row that holds it now: the Engine writes a session's rows again in the middle of a Turn (#4477); both told to the one that keeps who wrote the message, as each is learned (`onRow`, #4482); the person's messages of the session read a page at a time from the newest back, for a Regenerate, a Rerun, a retry and a queued message's row (`personMessages`, `findMessage`, #5444) | `message-rows.mjs` |
| The live steps: the Engine's events read into gtmworks's (a Turn began, its thinking, the Engine's wait line (#2520), Steps, words, its end), kept for readers | `events.mjs` |
| Reading a Conversation's Turns with no Engine call: the one open, the session held, the events as they come | `read.mjs` |
| Stop | `stop.mjs` |
| Steer: a person's words sent into the running Turn, with their images and files (#5168, prepared by `prepareAttachments` in `lib/conversation-references.mjs`), where each lands, or the next Turn (#1499) | `steer.mjs`, `lib/engine/gtmworks-plugin/steers.py` (says when the Turn read it) |
| The messages that waited together and the Engine runs as one Turn (#5168): they begin and end with it | `joined.mjs` |
| The rate limit's retry at its reset (#1493), sent only while the message's writer may still send (#4324, `lib/conversation-writers.mjs` writerMaySend), whose record goes with the message to its new row (`moveConversationWriter`, #4482), on a Provider still switched on at that moment (#4988, `lib/provider-models.mjs` providerSwitchOff, `lib/conversation-start.mjs` offeredAtReset), and the press that arms one a day or more away (#2520) | `retry.mjs` |
| Restart and resume: attached again after a drop or the Engine's restart, played back; a Turn this process did not see begin (#1486) | `resume.mjs` |
| The served model: which provider and model answered a finished Turn | `served.mjs` |
| Whose message a Turn answers, and that person told when it ends or stops at a question or a Permission request (#5081): who asked goes with the Turn through a retry, a steer, a run again and a change of process, and nothing of the Turn is kept | `told.mjs` |
| The Turns passed from one web process to another while they run (#4494, ADR 0081): what a Conversation's record carries, taken into the process that takes over, and what one that only follows lets go of. Which process may act is `lib/holding.mjs`, the asking between the two `lib/takeover.mjs`, and the web server's door that passes requests on `lib/holding-door.mjs`; a read here that ends with `{moved:true}` is asked again at once (`app/conversation/engine-run.ts`) | `handover.mjs` |
| Whose message the open Turns answer: on the main Agent, another person's waits, so the Administrator's mark on the session is never a running Turn's of someone else (#3903) | `turns/writer.mjs` |
| What started a Turn, a person's own message, a press or the Engine itself, so the mark is only the first one's (ADR 0085, `docs/engine-probes/own-turn.md`) | `../gtmworks-plugin/presses.py` |
| The Engine's requests a Turn waits on: questions and Permission requests (#1484) | `turns/requests.mjs` |
| The whole call a Permission request asks about, when a rule of the Engine's holds a tool for a person and its own text stops at 600 characters (#5144): held by gtmworks's plugin while the request is open, one place in each of the Engine's two processes, and read with the request (`docs/engine-probes/asked-calls.md`) | `turns/asked-call.mjs`, `../gtmworks-plugin/asked_calls.py` |
| A build an Agent asks a person to start (#5027): the request known by its words, its issue, and who may allow it; the press kept in the Activity log | `lib/asked-build.mjs`, `lib/asked-build-log.mjs` |
| The box for an Administrator's press, which connects an App (#4561) or installs a Skill (#4563) or a plugin (#4564): the Engine's connection card as a request the Turn waits on, and "Not now" | `turns/connections.mjs` |
| The box for a sign-in or a one-time code (#5402, ADR 0098): Hermes's own requests in both chats, and what a person typed handed to the Engine's socket and kept nowhere | `turns/sign-ins.mjs` |
| How such a box ended, read from the session's step | `sign-in-asks.mjs` |
| Who may answer it, its press and the Activity log's row, for both chats: the box is `app/conversation/sign-in-box.tsx` | `lib/sign-in-box.ts`, `lib/sign-in-log.mjs`, `app/api/sign-in-box/route.ts` |
| The Skill a box offers, read from the card's row and from the session's step (#4563) | `skill-offers.mjs` |
| The plugin a box offers, read the same way (#4564); its install, its switch and its proof in both processes of the Engine are `../agent-plugins.mjs` | `agent-plugin-offers.mjs` |
| Sub-agents (#1488): the views their events keep, the Engine's list joined with them for the shelf above the box (#5412), and the read that follows them | `turns/subagents.mjs` |
| The live read's lines (`turnLines`): the whole view as it opens, then what each call changes in it (`{change}`), which every reader folds with `viewFolder` (#5542); and the few a reader who opens in the middle of a Turn is told in place of all of them (`foldedLines`, #5220) | `lib/conversation-live.mjs`, `lib/live-steps.mjs` |
| The beat the live read writes while a Turn is silent, so the gateway's 60 s read timeout never cuts it (#2512; the page skips it in `app/conversation/engine-run.ts`) | `lib/live-beat.mjs` |
| An Outside assistant's acts on a Turn through `/mcp`: wait, steer, stop, answer a question or a Permission request, get a file, over the browser's modules (`lib/conversation-steer.ts`, `lib/conversation-live.mjs`); its shared gate is `lib/outside-assistant-gate.ts` (#2136) | `lib/outside-assistant-turn-tools.ts`, `lib/outside-assistant-reply.mjs` (the reply of one Turn from a page of messages) |
| Commands and Skills "/" offers, and one run (#1490); an open list told once the Engine says they changed (`commandsMoved`, #5068), which the socket hears (`turns/socket.mjs`) | `turns/commands.mjs` |
| Side tasks: /btw, /bg and /agents (#1502) | `side.mjs` |
| References: a file or an image staged with "@", and the toolsets "@" offers (#1501); a session that may hold an image staged for no message, cleared before its next submit (#1761) | `references.mjs` |
| Reactions on a message (#1492) | `reactions.mjs` |
| An Agent's own reaction on a person's message (#4567): put on the message's row by gtmworks's plugin (`gtmworks-plugin/reactions.py`), told to the pages by the tool's end (`reacted`), which read the session again | `events.mjs` |
| An Agent's sign that it has nothing to say (`NO_REPLY`, #4679): the Engine's interactive rule, for a stored reply and for one still being written, apart from a Routine's `isSilentReply`; the live read holds what may still be one (`turns/events.mjs`) | `lib/silent-reply.mjs` |
| Branch into a new session (#1491) | `branch.mjs` |
| Regenerate and edit: the session cut before a message and the words sent again (#1504) | `rerun.mjs` |
| Import of a Claude Code or Codex log (#1498) | `import.mjs` |
| An Agent's projects and a project's idea (#1497) | `turns/projects.mjs` |
| The shelf above the box: background processes, the goal, the to-do list and the working sub-agents (#5412) read and acted on; "Tasks completed" (#1508); a goal resumed from the shelf or by `/goal resume` set going again with the message the Engine answered, hidden (`goalGoesOn`); a Turn the Engine began by itself drawn as its own line (`lib/standing-turn.mjs`) | `turns/shelf.mjs` |
| A gate a goal holds from before (#5553), removed by the server with the Engine's own command as the goal is read or told, in a private Conversation and a Team chat; the goal is paused when it will not go | `turns/goal-gates.mjs` |
| A Team chat's live read for a page: its Turns one after another as the lines a Conversation's live read sends (`lib/team-chat-live.mjs`, `app/api/team-chat-live/route.ts`), and the page's hook that draws them with the Conversation's own parts (`app/c/[slug]/team/[agent]/team-live.ts`) (#2081) | `lib/team-chat-live.mjs` |
| A Team chat's sent messages until the session holds them, and one whose Run failed before the Engine stored it: how the Run ended (`runEndOf` in `lib/team-chat.ts`), the page's own copy marked with the cause and kept in the tab (#4397); and the Run of the reader's latest send once the session holds its message, so a reload reads its end (#4414); and what each was sent with, its files in the tab's memory alone, for "Try again" (#5378); and which of them wait for a Turn of their own, drawn under the reply in progress (#5390) | `app/c/[slug]/team/[agent]/team-sent.ts` |
| The reader's place in a Team chat: at its end until they leave it, then where they read, whoever writes and whatever is read above, and when the messages before the oldest are read for them (`useTeamPlace`, #5142) | `app/c/[slug]/team/[agent]/team-place.ts` |
| How many messages one load of a Team chat's earlier messages brings, for the server's page (`teamChatPage`) and the page that asks (#5142) | `lib/team-chat-earlier.mjs` |
| A Team chat's one watch: the Agent's Bot Chat attached through the plugin's `team-chat-watch` route while a Member has it open, its frames read as a Turn's own (#2081) | `turns/watch.mjs` |
| A Team chat's Stop: the watch's `interrupt` call on the plugin's route with the followed Turn's execution generation (`stopTeamChatTurn`), the route that checks the Member and keeps who stopped it (`app/api/team-chat-stop/route.ts`, `lib/team-chat.ts`), and the name joined to the Engine's own line for the stopped Turn (`lib/team-chat-stops.mjs`) (#2082) | `turns/watch.mjs` |
| The Engine's row of the message a Team chat's Turn answers, which its Stop's mark is bound to (#3225): read before the Stop is sent, and waited for by the mark alone when the Engine is slow to answer (#4595) | `turns/asked-row.mjs` |
| A Team chat's question and Permission request: the prompt the watch reads from the stream or the attach, drawn as the Conversation's card, and answered with the watch's `clarify` or `approve` call on the plugin's route (`answerTeamChatPrompt`), the first answer counting; the route that checks the Member and keeps who answered (`app/api/team-chat-answer/route.ts`, `lib/team-chat.ts`) (#2083) | `turns/watch.mjs` |
| "/" in a Team chat (#4476, ADR 0090): one command or Skill run by the watch's `command` call on the plugin's route (`runTeamChatCommand`), the server's part that checks the Role and what fits a shared chat, lists, completes and runs it, and sends the message one writes as the Member's own (`lib/team-chat-commands.ts`, `app/api/team-chat-commands/route.ts`), and what a command's message is drawn as (`commandInvocationText` in `lib/skill-invocation.mjs`) | `turns/team-command.mjs` |
| The goal and the loop of a Team chat (#5069, ADR 0097): what stands, read as the watch attaches and at each `session.control.update`, told to its readers and acted on by the plugin route's `control` call (`controlTeamChat`); the sub-agents working on the chat on the same shelf (#5412), listed by the route's `subagents` call and their events taken by the watch (`subagentFrame`), one stopped by `stop_subagent` (`stopTeamSubagent`); who may do each act and the page's way to it (`lib/team-chat-shelf.ts`, `app/api/team-chat-shelf/route.ts`); and the message the Engine begins such a Turn with, known by its first line (`lib/standing-turn.mjs`) | `turns/team-shelf.mjs` |
| A Team chat's past question and Permission request: drawn from the Bot Chat's session as settled cards once the Turn moved on (`lib/team-chat-cards.ts`), each named for who answered it, joined by the moment to the rows kept (`lib/team-chat-answers.mjs`, the join a stop's name shares in `lib/team-chat-moments.mjs`) (#2834) | `lib/team-chat-cards.ts` |
| The Member whose Team chat message was answered, told when its Run ends or its Turn waits on them (#5081): the Runs followed, each a row of `team_chat_awaited` until everyone is told (#5132), read by the process that holds as it starts, takes over or takes back, and the prompts that wait as the plugin keeps them (`waiting.py`, `docs/engine-probes/waiting-prompts.md`) | `lib/team-chat-told.mjs` |
| A Team chat's watch where the Agent is now: one held on a profile or Engine the Agent left opened again there, its readers with it (#2844), and a call made while the watch attaches waiting for its attach (#2838); a move hands the old chat's readers to the new one from where they were, a place read before the watch's own never moves it back, a call on its way keeps the old connection until answered (#2957), and a Stop or an answer whose place read overlaps the watch's own latest read is declined (#3156) | `turns/watch.mjs` |
| A private Conversation's attached files (#4633) and images also copied into the Agent's own `attachments/` folder of the work folder (`copyFilesToWork`, the Team chat's guarded copy), the words ending with where its tools open each (`prepareAttachments` in `lib/conversation-references.mjs`) and the block never drawn (`lib/conversation-messages.ts`), nor the block the Engine writes into the row after it (`withoutAttachedContext` in `lib/team-chat-words.mjs`) (#3558); the copies a send wrote taken back when it does not go, never one it found already there, one another send adopted or a file put under its name since (`removeWorkCopies`, `letCopiesGo`, #3612) | `turns/team-files.mjs` |
| Who wrote a message of the main Agent's Team chat, told to the Engine as the Run's `author`, and an Administrator's message marked under its own name before it is sent (#4607, ADR 0085); what the team tools then did, read from the live chat (`teamActs` in `app/api/team-chat-live/route.ts`) | `lib/team-chat-writer.mjs` |
| A Team chat message's files: written with the Engine's `file.attach` on a socket session that resumed the Bot Chat, their `@file:` lines opening the Run's words (`attachTeamChatFiles`), each copied into the Agent's own `attachments/` folder of the work folder through the plugin's Library upload, the Run's words ending with where its tools open each copy (`withWorkCopies`, #3255), sent from the page as a form (`app/api/team-chat/route.ts`), a send tried again staging them once (`lib/team-chat-sends.mjs`), and the Engine's blocks and gtmworks's block of copies taken off the words drawn (`lib/team-chat-words.mjs`) (#2084) | `turns/team-files.mjs` |
| The Conversation's capabilities on a profile's Engine handle (`turns`, `projects`), spread into `lib/engine/handle.mjs` | `turns/handle.mjs` |
| The Agents a reader sees in a Company, each with its profile, shared by `lib/engine/handle.mjs` and every list of Agents | `handle/seen-agents.mjs` |

## The server's reads: `lib/conversation-messages.ts` and `lib/conversation-messages/`

`lib/conversation-messages.ts` draws a page of the Conversation from the Engine's session (`pageMessages`) and reads its usage; `lib/conversations.ts` holds the shapes the page draws. The reads that find one thing in the session as the thread draws it are each a file:

| Concern | File |
|---|---|
| A private Conversation's newest messages read as its page is opened and drawn with it, before the browser's own read (#3028) | `lib/conversation-messages/first.ts` |
| A Conversation's files: one read by its key, and the Files tab's list, drawn from the rows gtmworks's plugin picks out of the whole session (`readSessionFiles`, `gtmworks-plugin/session_reads.py` `files`, #4482); the Library (`lib/library.ts`) reads the same list (`sessionFiles`) of the Conversations the plugin says name a file (`readSessionsWithFiles`, `with_files`, #4814) | `lib/conversation-messages/files.ts` |
| The Engine's own `user` rows no person wrote (a model or a personality switched, a Turn it began again): read as its notes, never drawn, counted as a message or found by search (#4477) | `lib/engine-notes.mjs` |
| A message the Engine queued, written in the session at once and marked (#5168): put after the reply in progress, and never the message a Turn answers | `lib/queued-rows.mjs` |
| A stored message as a person reads it: its words, and the images, files, links and linked Conversations it carries (`messageParts`) | `lib/conversation-messages/parts.ts` |
| What a person sent, from the Engine's row of it: never the line the Engine adds about the Agent's Screen, in a message drawn, copied, sent again, previewed or found by a search (#5400) | `lib/sent-ask.mjs` |
| An answer to a question with files, read back from the session: its words, and what went with it (`answerDrawn`, #5400) | `lib/conversation-messages/answers.ts` |
| A message the Engine folded its compaction summary into, a request it restated after one, and a summary alone: the reads of `lib/engine/sessions.mjs` go through `liveRows`, so a reader meets the live words (#4624); a restated request that names its original stands in its place, and is known by its uids (#5220); the Team chat reads the same | `lib/compaction-carrier.mjs` |
| Whether two readings name one message of the person's: by its uid, or one it stands for (#5220), else its row, never its words (#4477) | `lib/conversation-same-message.mjs` |
| The Steps and the thinking a Team chat's reply keeps once it lands, and a stopped Turn's (`replySteps`), read from the page's own rows; one opened is `teamChatStep` in `lib/team-chat.ts`, behind `app/api/team-chat-step/route.ts` (#4530) | `lib/team-chat-steps.ts` |
| A stored Turn's thinking in its places among its Steps (`turnThoughts`), for a private Conversation's reply and a Team chat's alike: the reasoning the Engine kept on each row, and how long each group of calls took (#5523) | `lib/conversation-thoughts.ts` |
| What a Team chat's Turns made (a Routine, a Task, an Agent, an App that waits for a sign-in), named for whoever reads the page and left out where they may not see it (`namedMade`, #4651) | `lib/team-chat-made.ts` |
| The files an Agent's message hands over, for a private Conversation and a Team chat: their numbers and kinds, the folders listed for a name written alone, and what a stopped work sandbox says of them (#4445) | `lib/reply-message-files.ts` |
| A Team chat's files: each message read with the folder of the Agent that wrote it, and nothing of `attachments/` (#4445); each file a Member sent, by the `@file:` line of its stored message, the one way to a file of `attachments/` (`attachedFiles`, #4534); one read by its key is `readTeamChatFile` in `lib/team-chat.ts`, its message found by its number however old (`findSessionMessage`, `gtmworks-plugin/session_reads.py` `find`, #4414), behind `app/c/[slug]/files/team/[agent]/[file]/route.ts` | `lib/team-chat-files.ts` |
| A Turn's voice notes, for a private Conversation and a Team chat (#4567): read from the rows of the plugin's tool (`gtmworks-plugin/voice_note.py`) with the words each says, their sounds opened by the row's key | `lib/reply-voice-notes.mjs` |
| The answer of both file routes: headers, `Range`, the ETag and the refusals | `lib/reply-file-answer.mjs` |
| A Turn that ended with nothing to say, and whether it left other work to draw, for both kinds of chat (#4679) | `lib/silent-turn.ts` |
| A reply read aloud | `lib/conversation-messages/speak.ts` |
| One Step of a reply opened, and what a Turn changed in one file (#5485) | `lib/conversation-messages/step.ts` |
| The lines a file tool changed, read from the diff or the words the Engine kept of its call, and what of them a person opens (#5485); the card's counts (`lib/turn-cards.mjs`) are of the same lines | `lib/file-changes.mjs` |
| The number a private Conversation's page draws one message under, for the search box's result that opens the chat at it (#5299) | `lib/conversation-messages/number.ts` |
| A Conversation a message links, checked as the sender's own and written as Hermes Desktop's `@session:` line; read back as the reader's own (#1505) | `lib/conversation-links.mjs` |
| The Engine's Kanban wake (`[kanban] Task …`, and the chat socket's `✔ … Kanban t_… done`, #4787) read as its Task, title and state, drawn as an Engine line over the Agent's answer, never as the person's message (#2882); a Task the Engine gave up on, drawn as that alone, its Agent told that no retry comes (`gtmworks-plugin/given_up.py`, #5018) | `lib/kanban-notice.mjs` |
| Who wrote each person's message (#3903): conversation_writers joined by the send key, then by the message's own uid, or the Engine's row where either side knows none (#4482), never its words, read for the messages a page draws alone (#4542); an old or unmapped message is the owner's | `lib/conversation-writers.mjs` |
| The one server gate on reading a Conversation: its owner or an Administrator of its Company, the same clause as the database's read policies (#3902) | `lib/conversation-access.ts` |

## The page

`app/c/[slug]/conversations/[id]/conversation.tsx` and `app/conversation-thread.tsx` only re-export the parts below, so the routes and the tests import what they did. Each part is a file of `app/conversation/`.

| Part | Component | Stylesheet |
|---|---|---|
| The frame and its body (`ConversationView`) | `view.tsx`, `chat-view.ts`, `live-store.ts` | `head.css` |
| The head: the title, its pill and the chat's menu | `head.tsx` | `head.css` |
| The transcript once read: the Engine's page, the open Turn and the notes about them (`EngineLoaded`) | `transcript.tsx` | `thread.css` |
| A typed /retry: asked again at once, or held until the page is told how the Turn of a drawn reply ended (#4413) | `typed-retry.ts` | |
| The Conversation store: every read of a Conversation takes its number from it and an answer from an older read never replaces rows a newer read drew; the view the page, the head's title and the transcript read (ADR 0063, #2754) | `conversation-store.ts` | |
| A send's Turn filed by the send's key, so its Steps, end and row join its message in any order (the server puts the key on every line of a Turn, `lib/conversation-live.mjs`, #2755) | `lib/turn-filing.ts` | |
| The send's key on the Engine side: kept beside the Turn it starts, put on each of its events, let go with its end, never sent to the Engine (#2755) | `send.mjs`, `events.mjs` | |
| The order of reads (`next`, `draw`), shared by the store and Settings › Apps (`app/company-apps-read.ts`, #2634) | `lib/read-order.ts` | |
| The rows rules the store applies: how the newest page and an older page join the rows drawn, and a stopped Turn's question drawn once, not in its stopped row and again on the older page that asked it (#2373) | `store-rows.ts` | |
| The Engine's messages as the page asks for them and this browser keeps them: the hook over the store (`useEnginePage`) | `engine-page.ts` | |
| The open Turn as it happens on the page; its live question card left undrawn while the session's read already holds it settled (`sessionAheadOfLive`, #3225) | `engine-run.ts` | |
| The live read's lines of sent messages that are this page's own send still on its way, so a message is drawn once (#2338) | `own-sends.ts` | |
| What the Engine holds in its queue, drawn last as waiting, once beside the page's own sends (#5168) | `queued-rows.ts` | |
| The placeholder while the Conversation loads | `placeholder.tsx` | `thread.css` |
| The placeholder's lines, which a page's loading frame draws too for a chat on its way (`app/frame.tsx`, #4909) | `placeholder-lines.tsx` | `thread.css` |
| The first messages the page's server read drawn in its HTML until the page has hydrated, with their steps, the same on the server and in the browser's first draw; the transcript then takes their place (#3028, #4152) | `first-preview.tsx` | `thread.css` |
| The thread: the turns in order, and the record they are drawn from | `turns.tsx`, `record.ts` | `thread.css` |
| One turn drawn as its own component, again only when its own message or place changes, its time formatted once; the reply being written is one too (`liveReply`, `app/run-activity.tsx`), and the stored reply takes its key and its root (`ReplyTurn`, `app/agent-reply.tsx`), so its elements stay (#5124) | `turn.tsx` | `thread.css` |
| A press on a button, or a tap on a message, of the thread that the thread slid from under the pointer, before a finger's lift or between it and the browser's click, still done, and on nothing else (#5124, #4772, #5347) | `held-press.ts` | |
| The reader's place: held while an older page is read, or kept at the transcript's end as it grows (`useReaderPlace`); in both chats, the text standing still while words are chosen in it or a message's menu is open, and under a press until its click (`useStandsStill`, #5328, #5358) | `scroll-place.ts` | |
| Where a reader left a chat they were not at the end of, private or Team, and the way back to it when the chat is opened again while this page lives, unless something in it is new (`useLeftAt`, #5339); and whether a Turn was at work in a private one as it was left, so that the leaving does not read what it comes to (`useAtWork`, #5387) | `left-at.ts` | |
| That the chat is on this person's screen, said to the server while it is so its answer is told to none of their browsers, and a pressed notification's way to the newest message; a Team chat's page uses it too (#5081, `lib/looking.mjs`, `lib/agent-answer-push.mjs`) | `app/chat-told.ts` | |
| The person's words asked again: Try again on a message left with no reply, with its images, and Send again on one not sent, each press's send key (`useAskAgain`) | `ask-again.ts` | |
| A reply's row: its face, its actions and where it was branched from; its ⋯ menu (Branch, Hand to an Agent, #5150, whose window is `app/hand-over.tsx`, and Put on a whiteboard, #5242), which a right-click on the reply opens too (`app/conversation-branch.tsx`, #2534) | `reply-row.tsx` | `message-actions.css` |
| "Put on a whiteboard" (#5242): the window that asks which board and for one line more, and sends the Agent that wrote the reply the message `lib/board-put.mjs` writes: by the composer (`send` in `chat-view.ts`), or from a Team chat in a new private Conversation | `board-put.tsx` | `board-put.css` |
| What is copied out of a chat (#5307): Copy under a message (`app/message-actions.tsx`) puts a reply's Markdown and the same words as HTML on the clipboard (`lib/reply-html.mjs`), and words copied by hand, on any page, go out as what they are (`app/copied-look.tsx`, `addons/plan-board/public/copied-words.mjs`) | | `message-actions.css` |
| What a paste into the message box brings (#5311): a file or a long text as an attachment, else the words with their links' addresses and their lists' marks (`pasted` in `app/conversation-composer.tsx`, `addons/plan-board/public/pasted-words.mjs`); a box that says how it keeps a paste, in `data-pasted`, is answered by `app/copied-look.tsx` | | |
| Regenerate and edit: their buttons, the editor in a message's place, the cut drawn while it runs (#1504) | `rerun.tsx` | `message-actions.css` |
| A reply drawn as Markdown, and a long message folded (`app/reply-markdown.tsx`) | | `reply.css` |
| A step and the Agent's thinking (`app/run-steps.tsx`, `app/thinking-block.tsx`); the Company knowledge line, the first row of the newest reply's steps fold (`StepsList`'s `knowledge`, passed by `turns.tsx`, #2476) | | `steps.css` |
| What an Agent did in a Turn in the order it happened, live and stored, in a Conversation and a Team chat: thinking and groups of calls (`app/turn-work.tsx`), cut into stretches, and which of a long Turn's fold, by `lib/conversation-stretches.mjs`; live words of thought put in their place by `withThought` (`lib/live-steps.mjs`) (#5523) | | `steps.css` |
| How long a running Turn and its Step have run, on the live line and the Step (`app/running-time.tsx`, #1549) | | `notes.css`, `steps.css` |
| A card in a reply: a question or a request to act, a made Agent's | `asking-card.tsx`; what is chosen on a question of several parts and not confirmed yet: `staged-parts.ts` | `cards.css` |
| An answer from the message box with files, links, linked Conversations or Tasks (#5400): how it is sent, and what the answered card draws under its words | `answer-send.ts`, `answer-with.tsx` | `cards.css` |
| What any box for an Administrator's press is made of: who may press it, its states, a press kept while its box is drawn again (#4561, #4563, #4564) | `request-box.tsx` | `cards.css` |
| The box that connects an App, while its Turn waits and in the reply it was left in (#4561); its press is `app/app-sign-in.ts` | `app-box.tsx` | `cards.css` |
| The box for a sign-in or a one-time code, while its Turn waits and the line it leaves in the reply (#5402) | `sign-in-box.tsx` | `cards.css` |
| The same box for a Skill of the hub (#4563): what it does, its source, the install check, for this Agent or for every Agent; its press is `/api/skill-hub`, and `/api/skill-box` says whether one a reply left is installed since | `skill-box.tsx` | `cards.css` |
| And for a plugin of Hermes's catalogue (#4564): what it adds, who keeps it, the security check, its keys' fields, and that it was switched off when it did not run; its press is `/api/agent-plugins`, which also says what the Agent has since | `plugin-box.tsx` | `cards.css` |
| And for the secret of a webhook the main Agent made (#5330): an Administrator copies it once; its press is `/api/webhook-secret`, which also says whether it still waits | `webhook-box.tsx` | `cards.css` |
| The Apps a made Agent's card names (`app/agent-card-apps.tsx`): each App the make tool gave it with its state read now, and the Owner's Undo through the one remove the App's page makes (`app/agent-app-remove.ts`, #2517) | | `cards.css` |
| The cards a reply leaves (`app/turn-cards.tsx`; a row of the "files changed" card and what it opens to, `app/file-changes.tsx`, #5485) and a line for a routine, a Card or a sign-in | `card-lines.tsx` | `turn-cards.css` |
| The whiteboards an Agent drew (#5051): a card each under its reply and as it works, its name, and how many of the nodes the reply wrote wait for a yes (#5242), read by the reader's own right; the board itself beside the chat, live (`app/board-pane.tsx`), or on its own page where the chat is too narrow for both | `board-card.tsx` | `turn-cards.css` |
| The question an Agent left for a person (#5559): under its reply and as it works, marked while it waits, then how it ended; its words read by the reader's own right, and the whole of it answered in that person's Inbox | `question-left.tsx` | `turn-cards.css` |
| What an Agent made, opened large beside the chat or over a narrow one: which is open (`app/artifact-area.tsx`, round every reply in `turns.tsx`), in the details' place (`useDetailsPlace`, `app/details-panel.tsx`), and the pane, fetched when one is opened (`app/artifact-pane.tsx`): its versions (`artifactVersions` in `lib/reply-embeds.mjs`), Copy, Download and what it is written in (#4562) | | `turn-cards.css` |
| A page an Agent made, live in its reply and in the pane (#4565, ADR 0086): the frame it runs in, its height, a press on its button and a spot marked on it (`app/agent-made-page.tsx`, `lib/agent-made-page.mjs`); how a press and a spot are written and read back (`lib/page-press.mjs`); a press in a private Conversation, sent by the composer or put in the queue above the box (`page-press.ts`), and in a Team chat (`team-chat.tsx`); why neither has an Administrator's right (`gtmworks-plugin/presses.py`) | `page-press.ts` | `turn-cards.css` |
| The files a message carries (`app/reply-files.tsx`), each with its size or why it cannot be opened (`app/reply-file-chip.tsx`, #4549); the ways a reply may write one (`lib/media-tags.mjs`); what the Agent is told of one that did not arrive (`gtmworks-plugin/handed.py`) | | `files.css` |
| The files under a person's message in both kinds of chat: an image as a thumbnail of itself from the press of Send, first from the browser's own copy (`lib/sent-images.ts`), then the stored one, by its name when neither can be drawn (#4534); a press opens it in the app's one file viewer, the message's other images a step away (`app/file-preview.tsx`, #5393) | `sent-files.tsx` | `files.css` |
| Cites (#5034), in both kinds of chat: the bar over words selected in a reply, a sent cite's card and the way back to its words (`cites.tsx`, over the words as they are drawn, `cite-words.ts`); a cite's tile in the message box and its comment's field (`cite-tile.tsx`). A cite travels as lines at the end of the person's message, which `lib/cites.mjs` writes and reads back for everything that shows a message's words: its bubble, Copy, an edit, a title, a row, a search result, the rail and an Outside assistant | `cites.tsx`, `cite-words.ts`, `cite-tile.tsx` | `cites.css` |
| The boards a message carries (#5173), in both kinds of chat: the box's "Sees" chip of the board beside the chat, taken off and put back, and its chips of Tasks and nodes (`carried.tsx`, the box's one hook and what a request says of them); the same chips under the sent message and the way back to the board (`sent-carried.tsx`). They travel as lines at the end of the person's message, which `lib/carried-boards.mjs` writes and reads back for everything that shows a message's words; the server alone fills them in, from ids, for its sender and all who read the chat (`lib/carried-check.mjs`, asked by the sends and by `app/api/carried-board/route.ts` for the chips). Which board is beside the chat, and a drag from a board to the box across the two windows, are `app/beside-board.ts` | `carried.tsx`, `sent-carried.tsx` | `box-menus.css` |
| A chat opened at one of its messages, as a result of the search box asks by its address (`?message=`), in a Team chat (#5082) and a private Conversation, whose files in the Library ask it too (#5299): gone to and lit by the cites' own way (`useGoTo`, `cites.tsx`), with the words searched for from `lib/team-chat-sought.ts` | `arrive.tsx` | `cites.css` |
| A message of a Team chat answered (#5083): the box's one answer and its tile, and the line over a sent message that goes to the one it answers by `cites.tsx`'s own way (`useGoTo`). It travels as lines at the end of the message, with the line that tells the Agent of the reactions, which `lib/team-chat-marks.mjs` writes and reads back for everything that shows a message's words; the server alone fills it in, from the message's number (`sendTeamChat` in `lib/team-chat.ts`) | `answers.tsx` | `cites.css` |
| A Member mentioned in a Team chat (#5084): the box's "@" list of Members, each one picked tied to its place in the words through every edit and undo, and a mention drawn in a sent message. It travels as a line of the message (`lib/team-chat-marks.mjs`); whom a message may mention, the row kept for each and their notification are `lib/team-chat-mentions.mjs`, told once the message is in the chat by `lib/team-chat-told.mjs`; `lib/team-chat-message.mjs` reads a stored message's words, time, delivery and number for all of them; the bell's lines are `app/shell-mentions.tsx`. gtmworks keeps who mentioned whom, on which message, and whether they saw it; the words stay in the Engine | `mentions.tsx` | `cites.css`, `box-menus.css` |
| The Members' reactions under a Team chat's message, by name (#5083): the chips (the picker is `app/message-reactions.tsx`'s), the rows gtmworks keeps, read with the page and told to the Agent with the next message (`lib/team-chat-reactions.ts`, `reactInTeamChat` in `lib/team-chat.ts`, `app/api/team-chat-react/route.ts`) | `team-reactions.tsx` | `message-actions.css` |
| The images, videos and sounds an Agent made, drawn in its reply itself, from its own or the Company's shared folder; read by the Conversation's file route, which answers a `Range` (`app/reply-media.tsx`, #2481); an image opens large in the app's one file viewer, the reply's others a step away (`app/file-preview.tsx`, #5393) | | `files.css` |
| A voice note (#4567): its player, with the words it says folded under it (`VoiceNote` in `app/reply-media.tsx`) | | `files.css` |
| The lines in the thread: stopped, a rate limit and its retry (the day it resets, #2520), cut, no connection, and the Engine's compaction summary folded (#2142); a turn queued | `notes.tsx` | `notes.css` |
| A message not sent, its answer lost and its Turn never begun, and its "Send again" (#1940) | `unsent.tsx` | |
| A command's answer in the thread, and where it stands: under the reply of the Turn it came during (`notePlace`, `noteIndex` in `lib/command-notes.ts`, #5390); the thread's quiet line, which a new chat and a Team chat draw too, so its rules come with the shell | `command-line.tsx` | `command-line.css` |
| The "?" quick help in an empty box | `quick-help.tsx` | `conversation.css` |
| A steer: the person's words in the running Turn, waiting or where they landed (#1499), and how they are sent, once however often the answer is lost (#4235) | `steer-in.tsx`, `steer-send.ts` | `steer.css` |
| The composer and the chat's own box | `composer.tsx`, `chat-composer.tsx` | `composer.css` |
| The message box's "/" and "@" lists and the chips a pick leaves in it, in every box | `app/conversation-composer.tsx` | `box-menus.css` |
| "/" of a chat's box and its server, for a private Conversation, an Agent's new chat, whose first message may be a command (#4828), and a Team chat alike (#4476): the list, the list again while it is open and changed (#5068), what can follow a command, one run, the line it leaves, and the line for a refused one | `slash.ts` | |
| A Conversation's context gauge and own options, drawn in its Agent's Activity Conversations section (#3707, #4042): model, thinking effort, fast mode, show reasoning, Plan first, and its context count, each read once its row is on the screen, one at a time; it draws the row, its gear on the title's line (#5521) | `app/agent-conversations.tsx`, `chat-options.tsx` | `chat-options.css` |
| The Conversation's own model and thinking level, under its message box, for its own person as a Manager or an Administrator (#5604); /model and /reasoning open it, and a send that moved the model tells it, through `lib/chat-choice.ts` | `chat-choice.tsx` | `chat-choice.css` |
| A chat opened from an Agent's Learning tab with /refine, /learn or /bundles written in its box (`?say=`, #3707) | `app/said-command.ts`, `lib/said-command.mjs` | |
| The queue above the box: its panel, a row's ⋯ menu (which a right-click on the row opens too, #2534), and the queue the person's browser keeps (#1500) | `queue.tsx`, `queue-store.ts` | `queue.css` |
| A sub-agent's row on that shelf, a private Conversation's and a Team chat's alike (#5412): its goal, whether it works and for how long, its Steps as the card's relay draws them, and Stop | `shelf-subagents.tsx` | `shelf.css` |
| The shelf above the queue: the Agent's goal, to-do list and background processes, and what the person's browser keeps of it (hidden, dismissed) (#1508) | `shelf.tsx`, `shelf-store.ts` | `shelf.css` |
| The parts of that shelf a Team chat's shares (#5069): its frame, a row's head and the goal's row. The Team chat's own, with the loop's row, is `app/c/[slug]/team/[agent]/team-shelf.tsx` | `shelf-parts.tsx` | `shelf.css` |
| The side panel's list of Conversations: its groups, their folds and the places its rows keep (#4434; `lib/sidebar.mjs` arrangeConversations, standingOf, movePlaces) | `app/recent-chats.tsx`, `app/conversation-places.tsx` | `app/shell/rows.css` |
| What a row of it says under its title: who it is and how it stands (#4434); what a Conversation ended with is read by gtmworks's plugin (`lib/session-words.ts`, `gtmworks-plugin/session_reads.py` last_words; the Inbox's chats that ended on a question ask the same read in `lib/chats-left.ts`, #5560) | `app/conversation-row.tsx` | `app/shell/rows.css` |
| The whole of a row (#4435): its facts, in the card a rested row opens beside the panel | `app/conversation-card.tsx` | `app/shell/row-facts.css` |
| The side panel's Agents, as names or one line of faces (#4436; `lib/sidebar.mjs` firstAgents, agentsByName), and the panel's width and edge | `app/sidebar-chats.tsx`, `app/panel-edge.tsx` | `app/shell/agents.css`, `app/shell/frame.css` |
| A row's ⋯ on a phone (#4435): the same facts and acts as a sheet, one of the shell's overlays (ADR 0075) | `app/conversation-sheet.tsx` | `app/shell/row-facts.css` |
| The strip of open chats and boards above every page, on a computer (#5035, #5171): the tabs, their menu, keys and marks; the list the person's browser keeps of them, and every change made to it (`lib/chat-tabs.mjs`); their titles and marks come in the side panel's own poll (`lib/sidebar-chats.ts` chatsAndTabs, and `lib/tab-boards.mjs` for a board's name) | `app/chat-tabs.tsx`, `app/chat-tabs-store.ts` | `app/shell/chat-tabs.css` |
| Two pages beside each other, on a computer (#5172, ADR 0094): the page in the frame and what the two windows say to each other (`lib/side-frame.ts`), which side a page opens in, their room, share and saved pairs (`lib/beside.mjs`) | `app/beside.tsx`, `app/beside-store.ts`, `app/beside-guest.tsx`, `app/beside-carry.ts`, `app/beside-item.ts`, `app/beside-pairs.ts`, `app/own-tab.ts` | `app/shell/beside.css` |
| A Conversation linked in a message (#1505): the list's row dragged or linked from its menu, and what the list and the box share | `linked-chat-row.tsx` | `app/shell/sidebar.css` |
| A Conversation linked in a message (#1505): the tile and its preview, the drop layer, the line said as one is linked, the sent chip | `linked-chat.tsx` | `composer.css` |
| An Agent's empty chat | | `empty-chat.css` |
| The Conversation's own strings (`conversation.en.json`) | `text.tsx` | |
| A person's own coloured labels on Conversations (#3908): the provider, the row's marks, the group's mark and the label dialog | `app/conversation-labels.tsx` | `conversation-labels.css` |
| A person's own snooze of a Conversation until a time (#3909): the Snoozed group's Unsnooze and the dialog's presets and picked time; kept on the Conversation's own row (`lib/sidebar.mjs` settleSnooze, `app/api/conversation-snooze/route.ts`) | `app/conversation-snooze.tsx` | `conversation-snooze.css` |
| The read mark an open page makes by itself, as a Conversation is opened or left and as a reply lands in the open one (#5250): a route, so it goes on working on a page left open across an update; the action a person presses writes the same mark (`markRead` in `lib/conversation-read.ts`, `app/api/conversation-read/route.ts`) | `app/recent-chats.tsx` | |
| A person's own saved views of the Conversations panel (#3911): the view menu's saved list and its name dialog (lib/sidebar.mjs addSavedView, applySavedView, `public.sidebar_views`) | `app/conversation-saved-views.tsx` | `conversation-saved-views.css` |

The voice bar and reading aloud are their own modules already (`app/read-aloud.tsx`, `app/live-voice.tsx`, `app/wake-word.tsx`).

The stylesheets beside the parts are pulled in by `app/shell.css` with `@import`, in the order the rules had in one file, so the cascade is the same; the rest of the shell's rules are files of `app/shell/` (`base.css`, `sidebar.css`, `agents.css`, `details.css`, `gallery.css`, `widths.css`, and `frame.css`: the rail, the top bar, the side panel, every page's head, Lead's dock and the phone's tab bar, #3701; `bell.css`: the top bar's bell and its panel, and `inbox.css`: Inbox's panel, head and lists, #3706) pulled in the same way. A new rule goes in its part's stylesheet, never in `app/shell.css`, which keeps only the raw values `tests/design-values.test.mjs` names there until each is a token. `app/conversation.css` is pulled in there too: a Team chat, a new chat and Lead's dock draw the same message box and thread as an open Conversation, so no rule of theirs comes with one route alone.

## The tests

The Turns' tests run the socket holder on the Hermes wire fake, a file per concern of a Turn; each calls `onTheFakeEngine()` from `tests/conversation-turns-helpers.mjs`, which also holds the helpers they share. A ticket adds its tests to its concern's file, or a new `tests/conversation-turns-<concern>.test.mjs` with its row in `tests/rows/`.

| Concern | Test file |
|---|---|
| Sending and queueing | `conversation-turns-send.test.mjs` |
| Readers, a drop and its playback | `conversation-turns-readers.test.mjs` |
| A reader who opens the Conversation in the middle of a Turn: told where it stands, not the Turn again (#5220) | `conversation-turns-late-reader.test.mjs` |
| The Conversation store: answers fed out of order, the view it gives (ADR 0063, #2754) | `components/conversation-store.test.tsx` |
| A question drawn once whether the live card or the session's copy reaches the page first (#3225) | `components/live-question-copy.test.tsx` |
| Stop | `conversation-turns-stop.test.mjs` |
| The person whose message it was told how it ended, and that it waits for them (#5081) | `conversation-turns-told.test.mjs` |
| A Turn that ends before it begins: Stop while its Agent starts, an Agent that cannot start (#4183) | `conversation-turns-start.test.mjs` |
| Steer | `conversation-turns-steer.test.mjs` |
| Steer with images and files (#5168) | `conversation-turns-steer-files.test.mjs` |
| An answer to a question with images and files (#5400) | `conversation-answer-files.test.mjs` |
| The live steps: labels, a Step's detail, thinking | `conversation-turns-steps.test.mjs` |
| The Engine's requests | `conversation-turns-requests.test.mjs` |
| A Team chat's watch: Steps live to every Member, a late joiner, no watch with nobody on the chat (#2081) | `conversation-turns-team-watch.test.mjs` |
| A Team chat's Stop whose mark was lost while a later Turn began (#5280) | `conversation-turns-team-stop-mark.test.mjs` |
| A Team chat's watch when its Agent moves: its readers follow, a Stop asks the chat the Agent has now, a call on its way is answered from the old one, and a Stop or an answer whose place read overlaps the watch's own is declined (#2844, #2957, #3156) | `conversation-turns-team-moves.test.mjs` |
| A Team chat's question and Permission request: the card, the first answer counting, a later one told taken (#2083) | `conversation-turns-team-answers.test.mjs` |
| A Team chat's past question and Permission request drawn settled with who answered (#2834) | `team-chat-past-cards.test.mjs` |
| "/" in a Team chat: a command or a Skill run on the watch, the server's list and run, and the page (#4476) | `conversation-turns-team-commands.test.mjs`, `team-chat-commands.test.mjs`, `components/team-chat-commands.test.tsx` |
| A goal and a loop in a Team chat (#5069): the watch's side; the Roles, the route, the live read and the one short line; the shelf; three Members and a Viewer on a whole stack | `conversation-turns-team-shelf.test.mjs`, `team-chat-shelf.test.mjs`, `components/team-chat-shelf.test.tsx`, `team-chat-shelf.spec.ts` |
| The Steps a Team chat's reply keeps, and one of them opened (#4530) | `team-chat-reply-steps.test.mjs` |
| A Team chat message's files on the Engine and their copies in the work folder (#2084, #3255) | `conversation-turns-team-files.test.mjs` |
| A Team chat send with files tried again, at once or after its staging was lost (#2084) | `team-chat-sends.test.mjs` |
| A Team chat message's words drawn without the Engine's blocks (#2084) | `team-chat-words.test.mjs` |
| Cites: how one travels and is read back; the bar, the comment, the box and the card; both chats on a whole stack with what the Engine was sent (#5034) | `cites.test.mjs`, `components/cites.test.tsx`, `cites.spec.ts` |
| The boards a message carries (#5173): how they travel and are read back; what the server lets a sender name; the box's chips; both sides on a whole stack with what the Engine was sent; the pinned Engine's own keeping of the lines | `carried-boards.test.mjs`, `carried-check.test.mjs`, `components/carried-boards.test.tsx`, `carried-boards.spec.ts`, `docs/engine-probes/carried-boards/` |
| Words said in a Team chat found by the search box, and the chat opened at the message (#5082) | `team-chat-search.test.mjs`, `components/team-chat-arrive.test.tsx`, `team-chat-search.spec.ts` |
| A private Conversation opened at the message a search result or a Library file is in (#5299) | `team-chat-search.test.mjs`, `command-search.spec.ts`, `library.spec.ts` |
| A Member mentioned in a Team chat (#5084): the form it travels in; who is told, and the notification; the send's refusals; the two routes; the table; the box, the message and the bell; several people on a whole stack | `team-chat-marks.test.mjs`, `team-chat-mentions.test.mjs`, `team-chat-reactions.test.mjs`, `team-chat-mentions-routes.test.mjs`, `supabase/tests/team_chat_mentions.sql`, `components/team-chat-mentions.test.tsx`, `team-chat-mentions.spec.ts` |
| A Team chat's message answered, and reacted to (#5083): the form it travels in; the server's send, read and refusals; the table; the page; two Members and a Viewer on a whole stack | `team-chat-marks.test.mjs`, `team-chat-reactions.test.mjs`, `supabase/tests/team_chat_reactions.sql`, `components/team-chat-answers.test.tsx`, `team-chat-answers.spec.ts` |
| A Team chat Run that ended with no reply tied to the message it delivered, never the chat's newest (#3250) | `team-chat-failed-turn.test.mjs` |
| The files a Team chat's messages name and the ones a Member sent with them, drawn and served to whoever may read it (#4445, #4534) | `team-chat-files.test.mjs` |
| A file named alone on its line, looked for in the folder of the full path above it, in both kinds of chat (#4445) | `reply-bare-names.test.mjs` |
| A background delegation's result row kept out of the Team chat thread on every page, and the writing line kept while the Agent works on it (#3332) | `team-chat-delegation.test.mjs` |
| The box that connects an App, and any other connection card answered with Continue (#4561) | `conversation-turns-connection-card.test.mjs`, `app-box.spec.ts` |
| The box that offers a Skill (#4563) | `conversation-turns-connection-card.test.mjs`, `plugin-skill-box.test.mjs`, `skill-box.spec.ts` |
| The box for a sign-in or a one-time code, in both chats (#5402) | `conversation-turns-sign-in.test.mjs`, `plugin-vault.test.mjs`, `sign-in-box.spec.ts` |
| The box that offers a plugin (#4564) | `agent-plugins.test.mjs`, `plugin-agent-plugins.test.mjs`, `agent-plugins.spec.ts`, `components/plugin-boxes.test.tsx` |
| The box that gives a new webhook's secret once (#5330) | `plugin-webhook-tool.test.mjs`, `webhook-box.spec.ts`, `components/webhook-box.test.tsx` |
| Sub-agents | `conversation-turns-subagents.test.mjs` |
| The rate limit's retry | `conversation-turns-retry.test.mjs` |
| A provider's usage limit: the Engine's wait line, and a reset a day or more away armed by a press (#2520) | `conversation-turns-provider-wait.test.mjs` |
| The line while the Engine sums up the earlier Conversation, read again after a reload (#5481) | `conversation-turns-summing.test.mjs` |
| A send forwarded to the gateway's queue behind a Turn of its own (a Kanban wake): queued, and drawn running only once its Turn begins (#2882) | `conversation-turns-forwarded.test.mjs` |
| A model call no retry can fix, and the fake's account walk | `conversation-turns-model-cause.test.mjs` |
| A session's model no provider serves, moved before its Turn (#2103) | `conversation-turns-model.test.mjs` |
| The Engine's restart | `conversation-turns-restart.test.mjs` |
| A Conversation longer than one frame of the socket: sent in, followed after a drop, a Team chat's file, a takeover (#5442), Regenerate and Rerun, a limit's retry, a branch, a queued message's row (#5444) | `conversation-turns-long.test.mjs` |
| A Turn this process did not see begin, resumed at start | `conversation-turns-resume.test.mjs` |
| The Turns, Screens, boards and Team chats passed between two web processes (#4494) | `takeover.test.mjs` (two processes, `takeover-web.mjs`), `takeover.spec.ts` (two whole web servers in a browser, `second-web.ts`) |
| Commands, /btw, /bg and /agents | `conversation-turns-commands.test.mjs` |
| The Agent's work and the served model | `conversation-turns-served.test.mjs` |
| Reactions, branch and import | `conversation-turns-react-branch-import.test.mjs` |
| A Turn that ends with nothing to say (#4679) | `silent-reply.test.mjs`, `conversation-turns-silent.test.mjs`, `silent-turn.test.mjs`, `conversation-voice-and-reactions.spec.ts` |
| Regenerate and edit | `conversation-turns-rerun.test.mjs` |
| A session's rows written again in the middle of a Turn (#4477) | `conversation-turns-rows.test.mjs` |
| The shelf: background processes, the goal, the to-do list | `conversation-turns-shelf.test.mjs` |
| Staged images and "@" references, and an image's copy in the work folder (#3558) | `conversation-turns-attachments.test.mjs` |

The fake Engine's chat socket: `tests/fake-hermes-socket.mjs` builds it from a module per family of methods under `tests/fake-hermes-socket/`, each answering its own methods (two that claim one method fail at once):

| Family | Module |
|---|---|
| Sessions: the state, events, rows and requests; create, resume, list, missed events, usage, history | `sessions.mjs` |
| What a session runs on: `config.set` of its model, thinking level, fast mode and reasoning display (#5604) | `fake-hermes-socket/choice.mjs` |
| Turns: a turn played, its tools and its rate limit; submit, steer, interrupt | `fake-hermes-socket/turns.mjs` |
| The Engine's requests answered | `fake-hermes-socket/requests.mjs` |
| The card that connects an App (#4561) or offers a Skill (#4563) | `fake-hermes-socket/cards.mjs` |
| The Company's saved sign-ins, the box that asks for one or for a code (#5402), and Hermes's own `vault.*` calls that Settings asks (#5403) | `fake-hermes-socket/vault.mjs` |
| The sub-agents delegate_task hands work to, and `subagent.list` and `subagent.interrupt` on them (#5412) | `fake-hermes-socket/subagents.mjs` |
| Commands | `fake-hermes-socket/commands.mjs` |
| Side tasks | `side-tasks.mjs` |
| Attachments | `attachments.mjs` |
| A message's rows: react and branch | `rows.mjs` |
| Projects and a side model's one answer | `fake-hermes-socket/projects.mjs` |
| Foreign sessions imported | `foreign.mjs` |
| The shelf: background processes, the goal and the to-do list; process.list, process.kill, session.control | `fake-hermes-socket/shelf.mjs` |
| A Bot Chat's watch: a viewer's `session.resume`, the turn's frames, `session.interrupt`, and the answers to its prompts (#2079) | `fake-hermes-socket/watch.mjs` |
| A Bot Chat's goal and loop, and the Turns the Engine begins for them by itself (#5069) | `fake-hermes-socket/team-shelf.mjs` |
| The gateway's own Turn in a Conversation's session (a Kanban wake), and a send forwarded to its queue meanwhile (#2882) | `fake-hermes-socket/owner.mjs` |
| The fake model, labels and a diff | `fake-hermes-socket/model.mjs` |
| The Engine's own words and the commands' catalogue | `words.mjs` |
