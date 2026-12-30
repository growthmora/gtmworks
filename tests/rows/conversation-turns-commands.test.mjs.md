file: `conversation-turns-commands.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, commands and side tasks (split from conversation-turns.test.mjs, #1753): the commands catalogue is read before the session opens and after (a Skill added shows in the next read; the profile's own quick commands kept apart by name)
promise, and a command run answers a Skill's message, a built-in's words, `/plan`'s message and a refusal (#1490)
promise; `/btw` answered beside a running Turn and `/bg` in a session of its own, whose own Conversation has the task as its open Turn until the Engine says it is done, whatever is run or sent there meanwhile, and which nothing here stops, even when its end comes before its task is named, a Turn its person sends meanwhile read before it, and `/agents` read from the session with only running processes and no progress line (#1502)
promise; the words after a command completed with `complete.slash` on the held session, and `/undo` refused while a Turn runs or answering the message taken back with its notice (#1509).
promise: A list read from the catalogue the Engine had before a Skill was added is told once the Engine says it changed, and read again it has the Skill; one that did not change, or whose page left, is told so, and a dropped socket has it read again (#5068).
promise: `/moa` is refused as busy (4009) while a Turn runs or waits to begin, the Engine asked nothing, and runs once none does; `/plan`, `/queue` and a Skill go on meanwhile (#5574).
runtime: 0.3 s
also guarded by: engine-commands.test.mjs (each command's Role)
also guarded by, engine-chat-socket.test.mjs (the fake against the probe's section 5)
decision: new (#1490)
decision, extended (#1502)
decision, split by concern (#1753)
decision, extended (#1509)
