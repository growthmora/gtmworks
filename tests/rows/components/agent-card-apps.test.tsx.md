file: `components/agent-card-apps.test.tsx`
promise: The Apps a made Agent starts with, on its card (#2517): each App is named with its state, read from the Agent's own profile and standing on the tool's answer until it lands; Undo takes one App from that Agent alone through the one remove the App's page makes (the same POST, `disconnect` with the Agent), toasts, and leaves the other Apps; an App the profile no longer has reads taken away with no Undo when the card is drawn again; a person whose Role may not change Apps sees the list without Undo; a removal the Engine refuses keeps the App and says so; an Agent made with no App draws no row and reads nothing; a card under no place gives the tool's own answer with no read; in Arabic the row, the states and Undo are worded as the Arabic catalogue words them.
runtime: 4 s
also guarded by: main-agent-makes-agent.spec.ts (the card on the local stack, in English and Arabic)
decision: new (#2517)
