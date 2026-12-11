file: `team-chat.spec.ts`
promise: An Agent's team chat is its Engine Bot Chat (#1027, ADR 0037): opening it the first time makes the one chat and a later open finds it; one Run carries the Member's words under their name in the Engine's shape and the screen never shows that head; the writer's row names the Company, the Agent, the Member and the Engine's delivery id, and a message whose row is gone is shown as a Member's with no name; two Members write in it and each sees both names with the Agent's reply after each, the other page following without a reload; while a Run is held open the screen says the Agent is writing, no Stop is drawn and the reply shows when it ends; a Viewer reads and cannot write, with the route refused and no Run started, and copies a reply and a Member's message by keyboard and by pointer (#1477)
promise; pressing an Agent opens the Member's private Conversation, a Turn on the Engine's socket (#1511)
promise, which still has live steps and Stop; no text of any message is in the database.
promise; since #2080 pressing an Agent opens its Team chat and the pen on its face opens that private Conversation, and a Viewer has no pen.
runtime: 60 s
also guarded by: conversation-socket.spec.ts (a Turn on the Engine session and Stop)
also guarded by, fake-hermes.mjs (the Bot Chat as the probe measured it)
also guarded by, supabase/tests/team_chat_writers.sql (who writes a row)
decision: new (#1027)
decision, extended (#2080)

## Cases

| `team-chat.spec.ts` "a Member opens an Agent's team chat: it is made, one Run carries the words under their name, and the same chat is found again" | stays | New (#1027): the whole path a person sees, over the fake Engine: the chat made once and found on a reload, the Run's input under the sender's name, the writer's row keyed by the delivery id, and every text column of the new table searched for the message. |
| `team-chat.spec.ts` "two Members write in one team chat and each sees both messages with the right names" | stays | New (#1027): two signed-in people, each name over its own message, in both browsers and after a reload. |
| `team-chat.spec.ts` "a message whose writer row is gone is shown as a Member's, with no name" | stays | New (#1027): the row deleted; the message stays and is never shown under another person. |
| `team-chat.spec.ts` "while a Run is open the screen says the Agent is writing, no Stop is drawn, and the reply shows when it ends" | stays | New (#1027): a held Run; the sender's words drawn at once, the writing line, no stop square, and the reply after the release. |
| `team-chat.spec.ts` "a turn the Agent could not answer stops saying it is writing, and says it was not answered" | stays | New (#1027): a failed Run's state, named by the sender's page, ends the writing line and shows one line that it was not answered. |
| `team-chat.spec.ts` "a Viewer reads the team chat and cannot write in it" | stays | New (#1027), changed by #1477: the View-only line, no composer, and the route refused with no Run started; the Viewer copies the Agent's reply by keyboard and a Member's message, each as written. |
| `team-chat.spec.ts` "a message from a profile that is no Agent is a line naming it, and a turn of a kind not drawn yet is a plain line, never hidden" | stays | New (#1027), changed by #1031: a message from a profile that is no Agent of the Company is a line naming its handle, with no head of the Engine's; a user turn of no shape gtmworks draws is a plain line, not dropped and not a person's message (a Routine's result was the example until #1029 drew it as that Routine's). |
| `team-chat.spec.ts` "a chat longer than one page opens on its newest and reads earlier messages when asked" | stays | New (#1027): 50 messages over one page; the newest page draws with a way back, and the oldest line of the chat appears once it is asked for. |
| `team-chat.spec.ts` "the pen opens the Member's private Conversation with the Agent, which still has live steps and Stop" | stays | New (#1027): the tile opens the empty private chat, a send moves to its Conversation, and the private chat keeps its live step and its stop square. Changed (#1511): the private message is a Turn on the Engine's socket, held after its Step by its own lines and released on the fake's socket, with no Run started; the team chat stays a Run. Changed (#2080): the tile opens the Team chat and the pen on it the private chat. |
