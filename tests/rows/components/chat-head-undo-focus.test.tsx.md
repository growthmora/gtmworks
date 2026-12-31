file: `components/chat-head-undo-focus.test.tsx`
promise: Archive from the chat's own menu, then Undo on its toast by keyboard: the Undo leaves with its toast and the keyboard goes back to that menu, never to the page.
runtime: 2 s
also guarded by: all-conversations-focus.test.tsx (the same Undo on All conversations)
decision: new (screen walk)
