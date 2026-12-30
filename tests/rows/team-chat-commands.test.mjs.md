file: `team-chat-commands.test.mjs`
promise: "/" in a Team chat on the server (#4476, ADR 0090): the list is the Member's Role's, less what rewrites, steers or queues in a chat its whole team reads, with a Skill just added in it; a Viewer has no list and runs nothing, and somebody who is no Member is refused.
promise: A command above the Role or one that does not fit is refused with why and the Engine is asked nothing; a Skill is one message sent as the Member's own, answered in the words the chat draws it by, and the same send asked again runs nothing twice.
promise: A command's words are answered to the Member who ran it and nothing is sent; one that did not run says why and may be asked again, and one that may have run is never run twice.
promise: A list still open is answered once the Agent's Skills changed, with the Member's Role read again then, and a Viewer waits for nothing (#5068).
promise: A goal's message carries the board beside the chat, `/goal pause` none, and a goal whose answer was lost says it may have run and is never run twice (#5585).
runtime: 1 s
also guarded by: engine-commands.test.mjs (every command's Role and fit)
also guarded by, team-chat.spec.ts (the same in the whole app)
decision: new (#4476)
