file: `team-chat-reactions.test.mjs`
promise: On the server (#5083) a message is answered by its number alone: who wrote it and what it says are read in the chat, and one that is gone refuses the send. A page draws the answer apart from the words, with files and a link's page beside it.
promise: A send asked again after a lost answer is answered by the one that went, with the reactions put since left for the next message; one near the longest the Engine takes with its author carries none (review of #5083).
promise: A reaction is kept as its person's own, starts no Turn, and is refused for a Viewer, on an Agent not shown, on one's own message and on none of the chat's; the next message tells the Agent in one line, once, and gives it back when it did not go. A page carries who reacted by name and what changed on older messages, and a message keeps its number as the session moves or is compressed.
runtime: 0.3 s
also guarded by: team-chat-marks.test.mjs (the form), supabase/tests/team_chat_reactions.sql (the table and who reads it), team-chat-answers.spec.ts
decision: new (#5083)
