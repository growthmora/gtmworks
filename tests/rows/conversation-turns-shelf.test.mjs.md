file: `conversation-turns-shelf.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, the shelf above the box (#1508; docs/engine-probes/conversation-socket.md section 13): a background process the Agent started reads running, then its exit code, and the Engine's own Turn after a process it asked to be told of ends wakes a reader waiting on the shelf; Stop ends one, then says it had ended; another session's process is not this one's.
promise: A goal set with `/goal` reads its state, turns and criteria; pause, resume and clear act on the Engine's own goal, and its wait condition reads as the Engine parks it.
promise: The to-do list updates as the Agent writes it, is read again from the session after a restart, and says when every task is done; a list written while the socket was away, whose update the playback no longer holds, is read from the session the socket resumes (CodeRabbit on #1901).
promise: The Turn's live read says when the shelf changed (`{shelf}`, withShelf), between its own lines, none lost or asked twice, so the shelf's own read answers at once and the page holds no long read of it (#3028).
promise: (#3028) A live read opened after the shelf changed says so first, before any line of its own, so a change heard between the page's read of the shelf and the opening of the Turn's live read still reaches the page.
promise: (#5553) A goal read with a gate has it removed by the server before the next Turn begins and goes on; one without is left alone; one whose gate cannot be removed is paused, and paused again when resumed.
runtime: 0.3 s
also guarded by: engine-chat-socket.test.mjs (the fake against the probe's section 13)
also guarded by, conversation-shelf.spec.ts (the page)
decision: new (#1508)
