file: `conversation-turns-provider-wait.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake, a provider's usage limit (#2520): the Engine's explained wait ("rate limited — resets in ~3d 6h, retrying in 600s") is told to the page while the Turn waits, without its marker, and a spinner frame or the Turn's next word ends it (each proved on its own), so the working line never says "Thinking…" over a wait; a reader who comes in mid-wait reads it
promise; a reset today is retried by itself as before (#1493), and a reset a day or more away schedules no retry: the Turn's end says it may be armed, a page opened later reads the limit still waiting, the person's press schedules the retry for the reset it was shown (a press for another reset arms nothing, nor a second press, nor one while a message is being checked), an end read again after it was armed and let go offers no press, Cancel lets it go, and a message sent meanwhile lets the limit go.
promise; a press for a reset the person was not shown arms nothing and the limit stays armable; a press while a message is being checked, or while it waits behind a submit already on its way, arms nothing, and the hold is let go once the message is admitted (#2669).
runtime: 1 s
also guarded by: tests/components/rate-limit-lines.test.tsx (the lines a page draws for them)
decision: new (#2520)
decision, extended (#2669): the mismatched reset is tried before the arm, and the hold lasts through the whole admission.
