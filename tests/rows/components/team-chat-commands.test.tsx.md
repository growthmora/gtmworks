file: `components/team-chat-commands.test.tsx`
promise: The Team chat's box with "/" (#4476, ADR 0090): the list is what the server answers for this Agent, read again each time it opens; a Skill that ran is the Member's own message in the server's words; a command's words are a quiet line, in an empty chat too, and no message; words that name no command go as a message under the same key.
promise: A refused command, one asked while the Agent works, with the Engine down or with no answer says what happened, keeps the typed words and is asked once.
runtime: 3 s
also guarded by: team-chat.spec.ts (the whole app)
decision: new (#4476)
