file: `components/agent-details.test.tsx`
promise: An Agent's details open beside the chat at 1440, named for it with its main mark, speciality and state, its settings link, and a Memory tab that opens on the Agent's own notes rather than a Soon mark (#350)
promise; the title pill hides and shows them, and beside the chat the panel has no Close (#4548)
promise; below 1024px they start closed, open over the chat with the focus on Close, and Escape closes them.
promise: (moved from conversations.spec.ts, #218)
promise: The Activity tab starts with the Agent's asleep screen, which nothing on can press, and an Agent with nothing yet shows the empty line of every tab, Memory's own line included when the Engine cannot be read.
promise: (moved from agent-details.spec.ts, #218)
promise: Below 1024px "N" pressed in the details over the new chat closes them and focuses the composer.
promise: (#173)
runtime: 7.0 s
also guarded by: agent-details.spec.ts (the panel's content on the app)
decision: new
decision; extended (#173, #350)
decision, the About a test quotes is the Engine's description, given as the screen reads it (#2317)
