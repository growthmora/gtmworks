file: `plugin-steers.test.mjs`
promise: gtmworks's plugin tells the open chat whose Agent has just read a steer, and no other, and says nothing in a process with no chat socket, so a steer read after a tool's end with no Step left is not waited for as the next Turn.
runtime: 0.5 s
also guarded by: conversation-turns-steer.test.mjs (what gtmworks does on hearing it)
decision: new
