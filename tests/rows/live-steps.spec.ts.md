file: `live-steps.spec.ts`
promise: A Conversation with Lead on the lane's fake Hermes (#646): while the Turn works, the line under the transcript says "Thinking…", then the call made now, and "Writing the reply…" once its calls ended, while the live steps list fills in, a path never shown and a failed call Failed with its error under it (#1640)
promise; a reload mid-Turn draws the line and the steps so far at once; the reply that lands carries the list in their place, once and still open, and read again from the session it holds the turn's calls.
promise: On the Engine since #883; a Turn on the Engine's chat socket since #1511, held by its message's own lines and a call that asks approval, on the profile of the Conversation's Agent.
runtime: 15 s
also guarded by: live-run-steps.test.mjs (the stream and the fold)
also guarded by, components/live-steps.test.tsx (the screen and the fallback)
decision: new (#646)

## Cases

| `live-steps.spec.ts` "while Lead works, its step now and its steps so far are on screen live, a reload keeps them, and the reply takes their place" | stays | The whole path of #646 on the lane's fake Hermes: the app follows the Conversation's Turn and passes each call to the page as it happens; the component test covers the fallback and the channel. On the Engine since #883. Changed (#1511): the Turn's Steps come from its message's `CALL` lines on the Engine's chat socket instead of a Run's event stream, so the line between the two calls and the reply's time from planted session times are no longer shown; the reply's list is read again from the session after a reload. |
