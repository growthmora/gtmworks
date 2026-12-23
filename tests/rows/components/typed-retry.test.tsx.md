file: `components/typed-retry.test.tsx`
promise: A typed /retry over a drawn reply whose Turn's end has not reached the page waits to be told, then asks the last message again; while a Turn is shown, or no reply is drawn yet, it says at once that it waits for the reply (#4413).
runtime: 1 s
also guarded by: `conversation-session-commands.spec.ts`
decision: new (#4413)
