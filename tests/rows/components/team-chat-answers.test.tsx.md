file: `components/team-chat-answers.test.tsx`
promise: Reply puts one message over the box, one at a time (#5083); it is sent by its number, kept over a reload with its words and a file, stays in the box when refused, and is never a command. The line over the sent message goes to the one it answers, reading the earlier messages first, and says when it is gone.
promise: The picker puts, changes and takes off one of the six at once; who reacted is shown by pointer, keyboard and press; one not kept goes back and says why; another Member's, on an older message too, comes with the next read. A Viewer sees both and is offered neither. Long names and lines in both directions fit at 390, 900 and 1440 px, with 44 px targets.
runtime: 8 s
also guarded by: components/cites.test.tsx (the way to a message, shared), team-chat-answers.spec.ts (two Members on a whole stack)
decision: new (#5083)
