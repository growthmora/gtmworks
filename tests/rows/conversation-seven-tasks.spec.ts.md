file: `conversation-seven-tasks.spec.ts`
promise: The acceptance of spec #1460 (#1510): its seven seeded tasks, one per group, as a Manager of the seeded test Company does them in one private Conversation, each with a page reload while its Turn runs that loses neither the request, the live Steps nor the reply.
promise: Writing: a message of over 3,000 characters with a pasted image and a PDF is kept when the page closes, found with both files when it opens again, sent, and the files go with it.
promise: Commands and Skills: "/" lists the Agent's Skills, one is picked as a chip and runs on a request.
promise: Queue and steering: a steer lands in the running Turn, a message waits queued, Stop ends the Turn and pauses the queue, Resume runs it.
promise: Voice: the Agent listening in Arabic, Ctrl+Shift+Space dictates Arabic words into the box, and the reply is read aloud by the Engine's speech route.
promise: Reading a reply: the Steps read under Hermes's own labels live, after the reload and once finished, one opens to its detail, and the reply draws its heading, table and list.
promise: Acting on a message: a reply is copied, a sent message edited and rerun, and the reply branched into a new Conversation of the person's own.
promise: The list: the Conversation is renamed and pinned while its Turn runs, found and opened by Ctrl+K search, marked unread once read, and found again.
runtime: 90 s (local run, 7 tests)
also guarded by: each group's own spec (unsent-draft, conversation-attachments, conversation-commands, conversation-steer-turn, conversation-queue, dictation, conversation-read-aloud, conversation-socket, conversation-read, conversation-rerun, conversation-branch, conversation-list, command-search)
decision: new (#1510)

## Cases

| `conversation-seven-tasks.spec.ts` "1. Writing: a long message with a pasted image and a PDF is kept when the page closes, found when it opens again, and sent" | stays | New (#1510): task 1 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "2. Commands and Skills: "/" lists the Agent's Skills, one is picked and runs on a request" | stays | New (#1510): task 2 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "3. Queue and steering: while the Agent works it is steered another way, a message is queued, and it is stopped" | stays | New (#1510): task 3 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "4. Voice: a message dictated in Arabic is sent, and the reply is read aloud" | stays | New (#1510): task 4 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "5. Reading a reply: the Steps read under Hermes's own labels, one opens to its detail, and the reply is formatted" | stays | New (#1510): task 5 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "6. Acting on a message: a reply is copied, a sent message edited and rerun, and a reply branched into a new Conversation" | stays | New (#1510): task 6 of spec #1460, with its reload mid-Turn. |
| `conversation-seven-tasks.spec.ts` "7. The list: a Conversation is renamed, pinned, marked unread, searched for and found" | stays | New (#1510): task 7 of spec #1460, with its reload mid-Turn. |
