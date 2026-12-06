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

<!-- page -->

## The tests

<!-- tests -->
