file: `conversation-steer-files.spec.ts`
promise: On a person's page (#5168): a pasted image with words offers Steer and goes into the running Turn with no message sent, is drawn with the steer while it waits, where it landed and after a reload; a CSV goes the same way with Ctrl+Enter on a phone, by its copied path; a steer refused as its Turn ends keeps its words and files in the box with nothing staged; one let go by Stop gives both back; a message the Engine queued waits once after the reply in progress, on this page, after a reload and on a second page, and is one bubble once its Turn begins.
runtime: 40 s
also guarded by: conversation-turns-steer-files.test.mjs, queued-rows.test.mjs
decision: new (#5168)
