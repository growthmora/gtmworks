file: `library-reads.test.mjs`
promise: The Library asks the Engine once for many which Conversations and which Tasks name a file, and reads only those, each Agent and its folder asked for once a read; the list is the one that reading every one gives, which an Engine whose plugin cannot say it still gets (#4814).
promise: When the Engine does not say which name a file, the list is told as partial, never as whole (#4814).
promise: Every way an Agent names a file that gtmworks opens is one the plugin finds, over its own Python: a tag, a path, a picture, a link and what the Engine made, but no link to the web (#4814).
promise: The plugin looks where the Files list reads a session, past a compression and never in a sub-agent's, and in a Task's Runs, comments, handed-in files and attachments, tells nothing of a board that is gone or archived, and has a session the store fails on read by itself (#4814).
runtime: 3 s
also guarded by: library-tasks.test.mjs (which Task files a reader is given)
also guarded by, conversation-files-list.test.mjs (the rows a session's files are drawn from)
also guarded by, plugin-walk (both reads on the pinned Engine)
decision: new (#4814)
