file: `conversation-turns-rerun.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, regenerate and edit (#1504): Regenerate cuts the last reply and asks again, the message on a new row of the Engine's and the session holding one reply to it; an edit of a middle message goes on from the new words and what came after is gone from the session and from what the model is asked; an edit of the first message cuts the session to nothing with the Engine's own consent; an edit while a Turn runs stops it, waits for its end and then cuts, the change kept; a row the session no longer holds is missing and nothing is sent, and one already gone stops nothing, the Turn another tab's rerun started running on; Regenerate never cuts a message sent after it from another tab; a cut refused busy is sent again only after the session is read again, so Regenerate never cuts a message written meanwhile and an edit goes on from its words (#1854)
promise; a Conversation not open is not open.
runtime: 1 s
also guarded by: conversation-rerun.spec.ts (the same on a person's page)
decision: new (#1504)
