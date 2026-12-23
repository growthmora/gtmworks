file: `components/archive-undo-pin.test.tsx`
promise: Undo of an archive names the Conversations that were pinned, so they go back to Pinned, from All conversations (one row or several) and from a chat's head; one that was not pinned is named as none, and a plain Restore names no pin (#4324).
runtime: 3 s
also guarded by: sidebar-acts.spec.ts (the same from the side panel, #4435)
decision: new (#4324)
