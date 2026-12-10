file: `unknown-starts.test.mjs`
promise: A start whose outcome was unknown stays unknown until Hermes names the run: a retry is never read as not started, whatever the Engine answers, while a first start of a key can still be refused.
runtime: 0.1 s
also guarded by: hermes-runs.test.mjs (the start on the fake Engine)
decision: keep
decision; extended (#413)
decision; the Conversation's old-record tests left with it (#883)
