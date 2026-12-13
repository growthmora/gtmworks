file: `fake-hermes-socket/turns.mjs`
promise: helper of `fake-hermes-socket.mjs` (#1753): a Turn played as the pinned Engine plays one, with its tools (a sub-agent's, a file's, the bridge's, a clarify, an approval's gate)
promise, its reply and its rate limit, the Engine's expansion of "@" references, and the methods that send (`prompt.submit` with a cut before a row)
promise, steer, stop (the busy queue let go) and refuse a PDF
promise; a rate limit's reset set and weighed on the lane server's clock (#3153)
runtime: —
also guarded by: `engine-chat-socket.test.mjs`
decision: helper
decision, new (#1753)
decision, extended (#3153)
