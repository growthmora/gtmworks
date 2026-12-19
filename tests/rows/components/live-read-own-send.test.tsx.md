file: `components/live-read-own-send.test.tsx`
promise: The page's own send answered while the live read that looks for the next Turn is still out sets the Agent working at once, with that one read still out (#3741): a session read that holds the sent message, landing before the live read finds its Turn, never draws the Agent as done, so a live voice call is never told the Agent is done while its own Turn runs.
runtime: 2 s
also guarded by: conversation-live-voice.spec.ts (the call's own queued Turn read before the live read finds it, replayed under FAKE_ENGINE_DISORDER=20261219-3)
decision: new (#3741)
