file: `components/details-after-chat.test.tsx`
promise: The Agent's details beside a chat come after the chat's own messages (#4510): on a page opened fresh the tab stands as the server drew it and asks the Engine for nothing until the chat has its messages; in a chat reached inside the app it is drawn once they are; a panel closed over the chat on a phone asks for nothing and holds nothing that stands as still loading until it is opened, and is as it was left when opened again; a person who reaches for the panel is not made to wait
promise; the two parts that show the Agent's Routines ask for them once, and a read asked after a change is always its own (#4510).
runtime: 1 s
also guarded by: components/agent-details-streaming.test.tsx (a tab still streaming in is never drawn twice)
decision: new
