# Where the Conversation's code lives

The Conversation's code is a file per concern (#1753), so two tickets that change two concerns of a Turn never edit one file, and one's merge leaves the other's pull request without a conflict. Read this map before you change the Conversation: add your code to the file of its concern, or to a new file beside them when it is a concern of its own, and add the new file's line here. `tests/conversation-shape.test.mjs` fails any of these files that grows past 600 lines, and any file in these places this map does not name.

## The Engine side: `lib/engine/turns/`

The socket holder (ADR 0046, #1473). `lib/engine/turns.mjs` only gathers the concerns' acts, so the code that drives a Conversation imports one module; its head comment says what the holder is.

| Concern | File |
|---|---|
| The socket every concern shares: one socket per Engine, a call and its answer, the frames taken, opened again after a drop | `socket.mjs` |
| The Conversations held in memory, found by gtmworks's own id, and the order sends and stops are written in | `chats.mjs` |
| Opening a Conversation's session for a Turn (resumed, or made) | `open.mjs` |
| Sending and queueing a message, the Engine's row of it, a send whose answer was lost | `send.mjs` |
| The live steps: the Engine's events read into gtmworks's (a Turn began, its thinking, Steps, words, its end), kept for readers | `events.mjs` |
| Reading a Conversation's Turns with no Engine call: the one open, the session held, the events as they come | `read.mjs` |
| Stop | `stop.mjs` |
| The rate limit's retry at its reset (#1493) | `retry.mjs` |
| Restart and resume: attached again after a drop or the Engine's restart, played back; a Turn this process did not see begin (#1486) | `resume.mjs` |
| The served model: which provider and model answered a finished Turn | `served.mjs` |
| The Engine's requests a Turn waits on: questions and Permission requests (#1484) | `requests.mjs` |
| Sub-agents (#1488) | `subagents.mjs` |
| Commands and Skills "/" offers, and one run (#1490) | `commands.mjs` |
| Side tasks: /btw, /bg and /agents (#1502) | `side.mjs` |
| References: a file or an image staged with "@", and the toolsets "@" offers (#1501) | `references.mjs` |
| Reactions on a message (#1492) | `reactions.mjs` |
| Branch into a new session (#1491) | `branch.mjs` |
| Import of a Claude Code or Codex log (#1498) | `import.mjs` |
| An Agent's projects and a project's idea (#1497) | `projects.mjs` |
| The Conversation's capabilities on a profile's Engine handle (`turns`, `projects`), spread into `lib/engine/handle.mjs` | `handle.mjs` |

## The server's reads: `lib/conversation-messages.ts` and `lib/conversation-messages/`

`lib/conversation-messages.ts` draws a page of the Conversation from the Engine's session (`pageMessages`) and reads its usage; `lib/conversations.ts` holds the shapes the page draws. The reads that find one thing in the session as the thread draws it are each a file:

| Concern | File |
|---|---|
| A Conversation's files: one read by its key, and the Files tab's list | `lib/conversation-messages/files.ts` |
| A reply read aloud | `lib/conversation-messages/speak.ts` |
| One Step of a reply opened | `lib/conversation-messages/step.ts` |

## The page

`app/c/[slug]/conversations/[id]/conversation.tsx` and `app/conversation-thread.tsx` only re-export the parts below, so the routes and the tests import what they did. Each part is a file of `app/conversation/`.

| Part | Component | Stylesheet |
|---|---|---|
| The frame and its body (`ConversationView`) | `view.tsx`, `chat-view.ts`, `live-store.ts` | `head.css` |
| The head: the title, its pill and the chat's menu | `head.tsx` | `head.css` |
| The transcript once read: the Engine's page, the open Run and the notes about them (`EngineLoaded`) | `transcript.tsx` | `thread.css` |
| The Engine's messages as the page reads and keeps them | `engine-page.ts` | |
| The open Run as it happens on the page | `engine-run.ts` | |
| The placeholder while the Conversation loads | `placeholder.tsx` | `thread.css` |
| The thread: the turns in order, and the record they are drawn from | `turns.tsx`, `record.ts` | `thread.css` |
| A reply's row: its face, its actions and where it was branched from | `reply-row.tsx` | `message-actions.css` |
| A reply drawn as Markdown, and a long message folded (`app/reply-markdown.tsx`) | | `reply.css` |
| A step and the Agent's thinking (`app/run-steps.tsx`, `app/thinking-block.tsx`) | | `steps.css` |
| A card in a reply: a question or a request to act, a made Agent's | `asking-card.tsx` | `cards.css` |
| The cards a reply leaves (`app/turn-cards.tsx`) and a line for a routine, a Card or a sign-in | `card-lines.tsx` | `turn-cards.css` |
| The files a message carries (`app/reply-files.tsx`) | | `files.css` |
| The lines in the thread: stopped, a rate limit, a retry, cut; a turn queued | `notes.tsx` | `notes.css` |
| A command's answer in the thread | `command-line.tsx` | |
| The composer and the chat's own box | `composer.tsx`, `chat-composer.tsx` | `composer.css` |
| An Agent's empty chat | | `empty-chat.css` |
| The Conversation's own strings (`conversation.en.json`, `conversation.ar.json`) | `text.tsx` | |

The voice bar and reading aloud are their own modules already (`app/read-aloud.tsx`, `app/live-voice.tsx`, `app/wake-word.tsx`).

The stylesheets beside the parts are pulled in by `app/shell.css` with `@import`, in the order the rules had in one file, so the cascade is the same; the rest of the shell's rules are files of `app/shell/` (`base.css`, `sidebar.css`, `details.css`, `gallery.css`, `widths.css`) pulled in the same way. A new rule goes in its part's stylesheet, never in `app/shell.css`, which keeps only the raw values `tests/design-values.test.mjs` names there until each is a token. `app/conversation.css`, which the Conversation's route imports, holds the page's own rules.

## The tests

<!-- tests -->
