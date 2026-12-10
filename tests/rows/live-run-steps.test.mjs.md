file: `live-run-steps.test.mjs`
promise: A Conversation's live page folds its Turn's socket calls as they happen (#646): a replayed start is drawn once, an end with no id closes the oldest open call of its tool, an end of no call changes nothing, and a Turn past 200 calls shows its first 200.
promise: A live call keeps Hermes's label from its start, on the call made now and once it ended, beside its raw preview (#1329).
promise: A Turn's view names each call and what a call opens to is a line of its own beside it; a view that names none has no ids (#1475).
runtime: 0.3 s
also guarded by: components/live-steps.test.tsx (on screen)
also guarded by, live-steps.spec.ts (the whole path)
decision: new (#646)
decision; a Run's events and their live read left with it (#1916)
