file: `conversation-answer-files.spec.ts`
promise: On a person's page (#5400): while an Agent's question waits, a message with an image or a file answers it and nothing is queued; of two parts with one picked, it answers the open one; the card shows the words and what was attached, after a reload too; what cannot go with the answer is said, and the message stays in the box.
runtime: 40 s
also guarded by: conversation-answer-files.test.mjs, conversation-steer-files.spec.ts (a message with files while the Agent works and no question waits)
decision: new (#5400)

## Cases

| `conversation-answer-files.spec.ts` "words with an image and a file answer the question at once, and the card shows them after a reload" | stays | New (#5400): the Engine's answer holds the words, the image's path and the file's copy, no second message is sent or queued, and the card draws both before and after a reload. |
| `conversation-answer-files.spec.ts` "of a question of two parts with one picked already, the words and the image go to the part left open" | stays | New (#5400): the pick is sent as picked and only the open part names the image. |
| `conversation-answer-files.spec.ts` "an image with no words answers too, and says to the Agent that it is the answer" | stays | New (#5400): the Agent is told in words, which the card never draws. |
| `conversation-answer-files.spec.ts` "an attachment that cannot go with the answer is told, and the message stays in the box" | stays | New (#5400): with every part chosen, and when the Engine takes no file, the box says why and keeps words and file; nothing is queued. |
| `conversation-answer-files.spec.ts` "a quote of the Agent's words answers the parts left open, and Steer never takes a file past the question" | stays | New (#5400): a quote travels in the words, so it answers with no files; with every part chosen, Steer with a file is held in the box as Send is. |
