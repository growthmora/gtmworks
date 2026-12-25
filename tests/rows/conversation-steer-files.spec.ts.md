file: `conversation-steer-files.spec.ts`
promise: On a person's page (#5168): a pasted image with words offers Steer and goes into the running Turn with no message sent, is drawn with the steer while it waits, where it landed and after a reload; a CSV goes the same way with Ctrl+Enter on a phone, by its copied path; a steer refused as its Turn ends keeps its words and files in the box with nothing staged; one let go by Stop gives both back; a message the Engine queued waits once after the reply in progress, on this page, after a reload and on a second page, and is one bubble once its Turn begins.
runtime: 40 s
also guarded by: conversation-turns-steer-files.test.mjs, queued-rows.test.mjs
decision: new (#5168)

## Cases

| `conversation-steer-files.spec.ts` "a pasted image is steered into the running Turn with its words, lands after the Step and is there after a reload" | stays | New (#5168): the steer waits and lands with its picture, the Engine is given the image's path and no message is sent, and the picture is on the steer after a reload. |
| `conversation-steer-files.spec.ts` "a CSV is steered with Ctrl+Enter on a phone, named by its copy in the Agent's work folder" | stays | New (#5168): the file is copied to the Agent's work folder and named by that copy, with the phone's box and the same keys. |
| `conversation-steer-files.spec.ts` "a steer refused as its Turn ends leaves the words and the files in the box, and nothing on the Engine" | stays | New (#5168): the route's refusal gives back words and files, and nothing is staged on the Engine for the next message. |
| `conversation-steer-files.spec.ts` "a steer let go by Stop gives back its words and its files" | stays | New (#5168): both come back into the box, to be sent again. |
| `conversation-steer-files.spec.ts` "a message the Engine queued waits once after the reply in progress, on every page, until its own Turn begins" | stays | New (#5168): the queued row is read as waiting on the sending page, after a reload and on a second page, then is one message under its own Turn. |
