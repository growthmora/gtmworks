file: `conversation-turns-retry.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, a rate limit's retry (#1493, split from conversation-turns.test.mjs, #1753): a Turn a rate limit ended is retried at the limit's reset as the same message, once, the session's first message too, a second after the reset so a provider whose clock is a little behind does not refuse it again; a retry whose timer fires before the reset waits out what is left, so the Engine does not refuse it again (#1953)
promise; a message staging an image lets the scheduled retry go first (#1501)
promise; Cancel lets the retry go with nothing sent and the message kept, and a new send lets it go, also while the retry reads the session before its cut, which then cuts nothing and sends nothing (#1493, Codex)
promise; a retry whose answer is lost is taken as sent, as a send's is, and replies once; a retry the socket drops before its cut ends failed by the person's row; a retry a rate limit ends again is not retried once more; a retry whose message is no longer the session's last cuts nothing; a retry whose answer is lost reads its new row as its Turn begins (#1493, CodeRabbit)
promise; a message sent while a retry waits is the Conversation's next Turn.
promise; a rate limit's end line carries its own Turn's send key, not the scheduled retry's (#2755, #2839).
runtime: 27 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
decision: new (#1493)
decision, split by concern (#1753)
decision, extended (#2839)
