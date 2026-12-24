file: `compaction-carrier.test.mjs`
promise: #4624: a message the Engine folded its compaction summary into is drawn as the message it is, in a Team chat and in a private Conversation: the summary is the folded line, a Member's words keep their name, files, mark and number, an Agent's words are its reply alone, a request restated after the compaction is not drawn a second time while its original is there (by its uid or its words) and is drawn once without the Engine's header when it is gone, the Turn keeps the Steps from before the compaction, a summary alone draws nothing in a Team chat in either role, and a person who quotes the Engine's words is drawn as they wrote them.
runtime: 0.3 s
also guarded by: tests/team-chat.spec.ts (the line and the words on the screen), tests/plugin-session-reads.test.mjs (the rows as the plugin answers them), tests/conversation-files-list.test.mjs (a carried Turn's files)
decision: new (#4624)
