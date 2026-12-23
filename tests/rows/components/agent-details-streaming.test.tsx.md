file: `components/agent-details-streaming.test.tsx`
promise: A chat that draws itself again as its page hydrates, while a tab of the Agent's details beside it still streams in, leaves the tab to its streamed copy: no part of it and none of its ids is on the page twice, beside the chat at 1440 px and over it at 390 px (#4171).
runtime: 2 s
also guarded by: team-chat.spec.ts (any id on the page twice fails it)
decision: new (#4171)
