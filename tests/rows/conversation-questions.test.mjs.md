file: `conversation-questions.test.mjs`
promise: #1328: the questions an Agent asked, read back from its Conversation's Engine session.
promise: An answered one keeps the choice picked or the words typed (also words that look like a list, on a question of one answer)
promise, several picks their list, and several questions in one call each their own answer; one never answered is closed, and one the session's newest page ends on is open; the Engine's skip hint and recommended mark are left out, and a call with no question is none.
runtime: 0.1 s
also guarded by: tests/conversation-steer.spec.ts (the questions drawn in the thread during and after the Run, and after a reload)
decision: new
