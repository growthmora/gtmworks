file: `conversation-options.test.mjs`
promise: A Conversation's own options and context gauge (#3707 closing slice): its live session's usage (`session.usage`) and context count, its model, fast mode and reasoning display are read, and the last two changed with `config.set` on that session alone, never on the Agent's profile (its model is `conversation-choice.test.mjs`'s, #5604); wrong values are refused; a stored Conversation opened afresh resumes to read them.
promise, a gauge asks the Engine no model list; the open options' read does (#4270).
runtime: 0.2 s
decision: new (#3707)
decision, extended (#4270)
